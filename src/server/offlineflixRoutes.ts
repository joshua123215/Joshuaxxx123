import { Router, Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import crypto from "crypto";
import {
  requireStrictAdminAuth,
  timingSafeStringEqual,
} from "./firebaseAuthVerify.js";
import {
  OfflineFlixDbError,
  getAllCatalogMovies,
  getCatalogMovieById,
  getEligibleCatalogMovies,
  readCatalogDatabase,
  upsertCatalogMovie,
} from "./offlineflixStore.js";
import {
  OfflineFlixMovieRecord,
  evaluateAcquisitionEligibility,
  sanitizeMovieId,
  validateDistributionRights,
  validateMediaSourceUrlSyntax,
  validateOptionalPosterUrl,
  validateSha256Checksum,
  verifyPublicDnsResolution,
} from "./offlineflixValidation.js";
import { logSecurityEvent, sanitizeString, isSafePublicUrl } from "./security.js";

export const offlineflixRouter = Router();

const manifestLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many OFFLINEFLIX provider requests.", code: "RATE_LIMITED" },
});

offlineflixRouter.use("/api/offlineflix", (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  next();
});

function getConfiguredProviderToken(): string {
  return (process.env.OFFLINEFLIX_PROVIDER_TOKEN || "").trim();
}

/**
 * Authenticates external OFFLINEFLIX machine-to-machine calls via `Authorization: Bearer <OFFLINEFLIX_PROVIDER_TOKEN>`.
 * Never accepts query-string tokens, never uses a hardcoded fallback secret, and fails closed (503) if unset.
 */
function requireProviderBearerAuth(req: Request, res: Response, next: NextFunction) {
  const configuredToken = getConfiguredProviderToken();
  if (!configuredToken) {
    return res.status(503).json({
      error: "OFFLINEFLIX_PROVIDER_TOKEN is not configured on the server.",
      code: "PROVIDER_NOT_CONFIGURED",
    });
  }

  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    logSecurityEvent("OFFLINEFLIX_PROVIDER_MISSING_TOKEN", {
      path: req.path,
      ip: req.ip,
    }, "warn");
    return res.status(401).json({
      error: "Unauthorized: Authorization Bearer token required.",
      code: "PROVIDER_AUTH_REQUIRED",
    });
  }

  const provided = authHeader.slice(7).trim();
  if (!timingSafeStringEqual(provided, configuredToken)) {
    logSecurityEvent("OFFLINEFLIX_PROVIDER_INVALID_TOKEN", {
      path: req.path,
      ip: req.ip,
    }, "warn");
    return res.status(403).json({
      error: "Forbidden: invalid OFFLINEFLIX provider token.",
      code: "INVALID_PROVIDER_TOKEN",
    });
  }

  return next();
}

function resolveRequestBaseUrl(req: Request): string {
  const configuredAppUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configuredAppUrl) {
    return configuredAppUrl;
  }
  const rawHost = String(req.get("host") || "joshuaxxx123.onrender.com").trim();
  const host = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : "joshuaxxx123.onrender.com";
  const proto = process.env.NODE_ENV === "production" ? "https" : (req.protocol === "https" ? "https" : "http");
  return `${proto}://${host}`;
}

function buildManifestEntry(movie: OfflineFlixMovieRecord, baseUrl: string) {
  return {
    id: movie.id,
    title: movie.title,
    releaseYear: movie.releaseYear,
    description: movie.description,
    genre: movie.genre,
    posterUrl: movie.posterUrl,
    language: movie.language,
    videoFormat: movie.videoFormat,
    fileSizeBytes: movie.fileSizeBytes,
    downloadUrl: `${baseUrl}/api/offlineflix/media/${encodeURIComponent(movie.id)}`,
    availabilityStatus: movie.providerAvailability,
    checksum: movie.fileChecksum,
    rights: {
      licenseType: movie.distributionRights.licenseType,
      rightsHolder: movie.distributionRights.rightsHolder,
      rightsVerified: true,
    },
    updatedAt: movie.updatedAt,
  };
}

function buildManifestPayload(baseUrl: string) {
  const eligibleMovies = getEligibleCatalogMovies();
  return {
    provider: "OFFLINEFLIX_PROVIDER",
    version: 1,
    generatedAt: new Date().toISOString(),
    transferPolicy: {
      autoTransferEnabled: false,
      targetBucketProvider: "cloudflare_r2_external",
      verificationRequiredBeforeUpload: true,
    },
    count: eligibleMovies.length,
    movies: eligibleMovies.map((m) => buildManifestEntry(m, baseUrl)),
  };
}

function handleOfflineFlixError(res: Response, err: any, fallbackMessage: string) {
  if (err instanceof OfflineFlixDbError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: "DATABASE_ERROR",
    });
  }
  console.error("[OfflineFlix] Unexpected error:", err?.message || err);
  return res.status(500).json({
    error: fallbackMessage,
    code: "INTERNAL_ERROR",
  });
}

// ============================================================================
// 1. PUBLIC-FACING (TOKEN-AUTHENTICATED) OFFLINEFLIX PROVIDER ENDPOINTS
// ============================================================================

offlineflixRouter.get(
  "/api/offlineflix/manifest",
  manifestLimiter,
  requireProviderBearerAuth,
  (req: Request, res: Response) => {
    try {
      const baseUrl = resolveRequestBaseUrl(req);
      const manifest = buildManifestPayload(baseUrl);
      return res.json(manifest);
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to build OFFLINEFLIX manifest.");
    }
  }
);

offlineflixRouter.get(
  "/api/offlineflix/media/:id",
  manifestLimiter,
  requireProviderBearerAuth,
  async (req: Request, res: Response) => {
    try {
      const movieId = sanitizeMovieId(req.params.id);
      if (!movieId) {
        return res.status(400).json({ error: "Invalid movie ID." });
      }

      const movie = getCatalogMovieById(movieId);
      if (!movie) {
        return res.status(404).json({ error: "Movie entry not found." });
      }

      const eligibility = evaluateAcquisitionEligibility(movie);
      if (!eligibility.eligible) {
        logSecurityEvent("OFFLINEFLIX_MEDIA_ACCESS_DENIED", {
          movieId,
          reasons: eligibility.reasons,
          ip: req.ip,
        }, "warn");
        return res.status(403).json({
          error: "Movie is not eligible or authorized for distribution.",
          reasons: eligibility.reasons,
        });
      }

      const syntaxCheck = validateMediaSourceUrlSyntax(movie.mediaSourceUrl, {
        allowVideoExtensionsOnly: true,
      });
      if (!syntaxCheck.ok || !syntaxCheck.url) {
        return res.status(400).json({ error: syntaxCheck.error || "Invalid media source URL." });
      }

      const dnsCheck = await verifyPublicDnsResolution(syntaxCheck.url);
      if (!dnsCheck.ok) {
        logSecurityEvent("OFFLINEFLIX_MEDIA_SSRF_BLOCKED", {
          movieId,
          reason: dnsCheck.error,
          ip: req.ip,
        }, "warn");
        return res.status(400).json({ error: dnsCheck.error || "Blocked unsafe media origin." });
      }

      // Safely traverse up to 3 redirects, checking every hop against SSRF & public DNS
      let currentUrl = syntaxCheck.url;
      let upstream: globalThis.Response | null = null;
      const forwardHeaders: Record<string, string> = {
        "User-Agent": "OfflineFlixProviderGateway/1.0",
      };
      if (typeof req.headers.range === "string" && /^bytes=\d*-\d*$/i.test(req.headers.range.trim())) {
        forwardHeaders["Range"] = req.headers.range.trim();
      }

      for (let hop = 0; hop < 4; hop++) {
        const hopSafety = isSafePublicUrl(currentUrl);
        if (!hopSafety.safe) {
          return res.status(400).json({ error: "Prohibited redirect target URL." });
        }
        const hopDns = await verifyPublicDnsResolution(currentUrl);
        if (!hopDns.ok) {
          return res.status(400).json({ error: hopDns.error || "Unsafe redirect destination." });
        }

        const resp = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          headers: forwardHeaders,
          signal: AbortSignal.timeout(15000),
        });

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get("location");
          if (!loc) break;
          currentUrl = new URL(loc, currentUrl).toString();
          continue;
        }
        upstream = resp;
        break;
      }

      if (!upstream || !upstream.ok) {
        return res.status(upstream ? upstream.status : 502).json({
          error: "Upstream authorized media source is currently unavailable.",
        });
      }

      const contentType = upstream.headers.get("content-type") || "video/mp4";
      const contentLength = upstream.headers.get("content-length");
      const contentRange = upstream.headers.get("content-range");
      const safeFileName = `${movie.id}.${movie.videoFormat || "mp4"}`.replace(/[^a-z0-9._-]/gi, "_");

      res.status(upstream.status);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${safeFileName}"`);
      if (contentLength) res.setHeader("Content-Length", contentLength);
      if (contentRange) res.setHeader("Content-Range", contentRange);
      if (movie.fileChecksum?.value) {
        res.setHeader("X-Content-Sha256", movie.fileChecksum.value);
      }

      if (!upstream.body) {
        return res.end();
      }

      const reader = upstream.body.getReader();
      req.on("close", () => {
        reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.writableEnded) {
          res.write(Buffer.from(value));
        }
      }
      if (!res.writableEnded) res.end();
    } catch (err: any) {
      if (!res.headersSent) {
        return handleOfflineFlixError(res, err, "Failed to stream authorized media file.");
      }
      if (!res.writableEnded) res.end();
    }
  }
);

// ============================================================================
// 2. ADMIN-ONLY MANAGEMENT ENDPOINTS (Strict Firebase ID Token / Secret Auth)
// ============================================================================

offlineflixRouter.get(
  "/api/offlineflix/admin/manifest-status",
  requireStrictAdminAuth,
  (req: Request, res: Response) => {
    try {
      const db = readCatalogDatabase();
      const baseUrl = resolveRequestBaseUrl(req);
      const manifest = buildManifestPayload(baseUrl);
      const movies = getAllCatalogMovies();

      return res.json({
        providerTokenConfigured: Boolean(getConfiguredProviderToken()),
        adminSecretConfigured: Boolean((process.env.ADMIN_API_SECRET || "").trim()),
        schemaVersion: db.schemaVersion,
        updatedAt: db.updatedAt,
        counts: {
          total: movies.length,
          eligible: manifest.count,
          approved: movies.filter((m) => m.authorizationStatus === "approved").length,
          pending: movies.filter((m) => m.authorizationStatus === "pending").length,
          rejected: movies.filter((m) => m.authorizationStatus === "rejected").length,
          disabled: movies.filter((m) => m.providerAvailability === "disabled").length,
          rightsVerified: movies.filter((m) => m.distributionRights?.rightsVerified).length,
        },
        manifestPreview: manifest,
      });
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to read manifest status.");
    }
  }
);

offlineflixRouter.get(
  "/api/offlineflix/admin/movies",
  requireStrictAdminAuth,
  (_req: Request, res: Response) => {
    try {
      const movies = getAllCatalogMovies();
      return res.json({ movies });
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to list OFFLINEFLIX movies.");
    }
  }
);

offlineflixRouter.post(
  "/api/offlineflix/admin/movies",
  requireStrictAdminAuth,
  async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const title = sanitizeString(body.title, 140);
      if (!title) {
        return res.status(400).json({ error: "Movie title is required." });
      }

      const id = sanitizeMovieId(body.id, title);
      if (!id || id.length < 2) {
        return res.status(400).json({ error: "A valid unique movie ID is required." });
      }

      const urlCheck = validateMediaSourceUrlSyntax(body.mediaSourceUrl, {
        allowVideoExtensionsOnly: true,
      });
      if (!urlCheck.ok || !urlCheck.url) {
        return res.status(400).json({ error: urlCheck.error || "Invalid media URL." });
      }

      const dnsCheck = await verifyPublicDnsResolution(urlCheck.url);
      if (!dnsCheck.ok) {
        return res.status(400).json({ error: dnsCheck.error || "Media host failed DNS safety validation." });
      }

      const posterCheck = validateOptionalPosterUrl(body.posterUrl);
      if (!posterCheck.ok) {
        return res.status(400).json({ error: posterCheck.error });
      }

      const checksumCheck = validateSha256Checksum(body.fileChecksum);
      if (!checksumCheck.ok) {
        return res.status(400).json({ error: checksumCheck.error });
      }

      const rightsCheck = validateDistributionRights(body.distributionRights);
      if (!rightsCheck.ok || !rightsCheck.rights) {
        return res.status(400).json({ error: rightsCheck.error });
      }

      let releaseYear: number | null = null;
      if (body.releaseYear !== undefined && body.releaseYear !== null && String(body.releaseYear).trim() !== "") {
        const yr = Number(body.releaseYear);
        if (!Number.isInteger(yr) || yr < 1888 || yr > 2100) {
          return res.status(400).json({ error: "Release year must be a valid integer between 1888 and 2100." });
        }
        releaseYear = yr;
      }

      let fileSizeBytes: number | null = null;
      if (body.fileSizeBytes !== undefined && body.fileSizeBytes !== null && String(body.fileSizeBytes).trim() !== "") {
        const bytes = Number(body.fileSizeBytes);
        if (!Number.isFinite(bytes) || bytes <= 0) {
          return res.status(400).json({ error: "File size must be a positive number of bytes." });
        }
        fileSizeBytes = Math.round(bytes);
      }

      const genreList = Array.isArray(body.genre)
        ? body.genre.map((g: unknown) => sanitizeString(g, 40)).filter(Boolean).slice(0, 8)
        : typeof body.genre === "string"
        ? body.genre.split(",").map((g: string) => sanitizeString(g, 40)).filter(Boolean).slice(0, 8)
        : [];

      const inferredExt = new URL(urlCheck.url).pathname.split(".").pop()?.toLowerCase() || "mp4";
      const videoFormat = sanitizeString(body.videoFormat || inferredExt, 12).toLowerCase() || "mp4";
      if (!["mp4", "mkv", "webm", "mov", "m4v"].includes(videoFormat)) {
        return res.status(400).json({ error: "Video format must be mp4, mkv, webm, mov, or m4v." });
      }

      const existing = getCatalogMovieById(id);
      const now = new Date().toISOString();

      // New or updated entries always start as pending until explicitly approved with verified rights
      const draft: OfflineFlixMovieRecord = {
        id,
        title,
        releaseYear,
        description: sanitizeString(body.description, 1000),
        genre: genreList,
        posterUrl: posterCheck.url,
        language: sanitizeString(body.language, 40) || "English",
        videoFormat,
        fileSizeBytes,
        fileLocationType: "external_https",
        mediaSourceUrl: urlCheck.url,
        fileChecksum: checksumCheck.checksum,
        distributionRights: rightsCheck.rights,
        authorizationStatus: "pending",
        providerAvailability: "unavailable",
        acquisitionEligibility: { eligible: false, reasons: [] },
        reviewedBy: null,
        reviewedAt: null,
        rejectionReason: null,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      draft.acquisitionEligibility = evaluateAcquisitionEligibility(draft);

      const saved = upsertCatalogMovie(draft);
      logSecurityEvent("OFFLINEFLIX_MOVIE_SAVED", {
        movieId: saved.id,
        rightsVerified: saved.distributionRights.rightsVerified,
        admin: (req as any).adminActor,
      }, "info");

      return res.status(existing ? 200 : 201).json({ movie: saved });
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to save OFFLINEFLIX movie entry.");
    }
  }
);

offlineflixRouter.post(
  "/api/offlineflix/admin/movies/:id/approve",
  requireStrictAdminAuth,
  async (req: Request, res: Response) => {
    try {
      const movieId = sanitizeMovieId(req.params.id);
      const existing = getCatalogMovieById(movieId);
      if (!existing) {
        return res.status(404).json({ error: "Movie entry not found." });
      }

      // Critical Rule: Approval must NEVER override missing distribution rights
      if (
        !existing.distributionRights?.rightsVerified ||
        !existing.distributionRights?.rightsHolder?.trim() ||
        !existing.distributionRights?.evidenceUrlOrRef?.trim()
      ) {
        return res.status(400).json({
          error: "Cannot approve movie: verified distribution rights, rights holder, and license evidence are required. Approval cannot override missing rights.",
          code: "MISSING_DISTRIBUTION_RIGHTS",
        });
      }

      const urlCheck = validateMediaSourceUrlSyntax(existing.mediaSourceUrl, {
        allowVideoExtensionsOnly: true,
      });
      if (!urlCheck.ok || !urlCheck.url) {
        return res.status(400).json({
          error: urlCheck.error || "Cannot approve movie with an invalid media URL.",
        });
      }

      const dnsCheck = await verifyPublicDnsResolution(urlCheck.url);
      if (!dnsCheck.ok) {
        return res.status(400).json({
          error: dnsCheck.error || "Cannot approve movie: media URL failed DNS safety validation.",
        });
      }

      const updated: OfflineFlixMovieRecord = {
        ...existing,
        authorizationStatus: "approved",
        providerAvailability: "available",
        rejectionReason: null,
        reviewedBy: (req as any).adminActor || "admin",
        reviewedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      updated.acquisitionEligibility = evaluateAcquisitionEligibility(updated);

      const saved = upsertCatalogMovie(updated);
      logSecurityEvent("OFFLINEFLIX_MOVIE_APPROVED", {
        movieId: saved.id,
        admin: (req as any).adminActor,
      }, "info");

      return res.json({ movie: saved });
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to approve OFFLINEFLIX movie.");
    }
  }
);

offlineflixRouter.post(
  "/api/offlineflix/admin/movies/:id/reject",
  requireStrictAdminAuth,
  (req: Request, res: Response) => {
    try {
      const movieId = sanitizeMovieId(req.params.id);
      const existing = getCatalogMovieById(movieId);
      if (!existing) {
        return res.status(404).json({ error: "Movie entry not found." });
      }

      const reason = sanitizeString(req.body?.reason, 300) || "Rejected by administrator (unauthorized or unverified source).";
      const updated: OfflineFlixMovieRecord = {
        ...existing,
        authorizationStatus: "rejected",
        providerAvailability: "unavailable",
        rejectionReason: reason,
        reviewedBy: (req as any).adminActor || "admin",
        reviewedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      updated.acquisitionEligibility = evaluateAcquisitionEligibility(updated);

      const saved = upsertCatalogMovie(updated);
      logSecurityEvent("OFFLINEFLIX_MOVIE_REJECTED", {
        movieId: saved.id,
        reason,
        admin: (req as any).adminActor,
      }, "info");

      return res.json({ movie: saved });
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to reject OFFLINEFLIX movie.");
    }
  }
);

offlineflixRouter.post(
  "/api/offlineflix/admin/movies/:id/availability",
  requireStrictAdminAuth,
  (req: Request, res: Response) => {
    try {
      const movieId = sanitizeMovieId(req.params.id);
      const existing = getCatalogMovieById(movieId);
      if (!existing) {
        return res.status(404).json({ error: "Movie entry not found." });
      }

      const requested = typeof req.body?.availability === "string" ? req.body.availability.trim() : "";
      if (requested !== "available" && requested !== "disabled") {
        return res.status(400).json({ error: "availability must be 'available' or 'disabled'." });
      }

      if (requested === "available" && (!existing.distributionRights?.rightsVerified || existing.authorizationStatus !== "approved")) {
        return res.status(400).json({
          error: "Cannot mark as available until distribution rights are verified and movie is approved.",
          code: "RIGHTS_OR_APPROVAL_REQUIRED",
        });
      }

      const updated: OfflineFlixMovieRecord = {
        ...existing,
        providerAvailability: requested,
        updatedAt: new Date().toISOString(),
      };
      updated.acquisitionEligibility = evaluateAcquisitionEligibility(updated);

      const saved = upsertCatalogMovie(updated);
      logSecurityEvent("OFFLINEFLIX_AVAILABILITY_UPDATED", {
        movieId: saved.id,
        availability: requested,
        admin: (req as any).adminActor,
      }, "info");

      return res.json({ movie: saved });
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to update movie availability.");
    }
  }
);

offlineflixRouter.post(
  "/api/offlineflix/admin/movies/:id/probe",
  requireStrictAdminAuth,
  async (req: Request, res: Response) => {
    try {
      const movieId = sanitizeMovieId(req.params.id);
      const existing = getCatalogMovieById(movieId);
      if (!existing) {
        return res.status(404).json({ error: "Movie entry not found." });
      }

      const urlCheck = validateMediaSourceUrlSyntax(existing.mediaSourceUrl, {
        allowVideoExtensionsOnly: true,
      });
      if (!urlCheck.ok || !urlCheck.url) {
        return res.status(400).json({ error: urlCheck.error || "Invalid media URL." });
      }
      const dnsCheck = await verifyPublicDnsResolution(urlCheck.url);
      if (!dnsCheck.ok) {
        return res.status(400).json({ error: dnsCheck.error || "Unsafe media host." });
      }

      let currentUrl = urlCheck.url;
      let headResp: globalThis.Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const hopSafety = isSafePublicUrl(currentUrl);
        if (!hopSafety.safe) {
          return res.status(400).json({ error: "Prohibited redirect target URL." });
        }
        const hopDns = await verifyPublicDnsResolution(currentUrl);
        if (!hopDns.ok) {
          return res.status(400).json({ error: hopDns.error || "Unsafe redirect target." });
        }
        const resp = await fetch(currentUrl, {
          method: "HEAD",
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
          headers: { "User-Agent": "OfflineFlixProviderVerifier/1.0" },
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get("location");
          if (!loc) break;
          currentUrl = new URL(loc, currentUrl).toString();
          continue;
        }
        headResp = resp;
        break;
      }

      if (!headResp || !headResp.ok) {
        return res.status(502).json({
          error: `Media source probe failed (HTTP ${headResp?.status || "unreachable"}).`,
        });
      }

      const lenRaw = headResp.headers.get("content-length");
      const detectedSize = lenRaw && /^\d+$/.test(lenRaw) ? parseInt(lenRaw, 10) : existing.fileSizeBytes;
      const contentType = (headResp.headers.get("content-type") || "").toLowerCase();

      const updated: OfflineFlixMovieRecord = {
        ...existing,
        fileSizeBytes: detectedSize || existing.fileSizeBytes,
        updatedAt: new Date().toISOString(),
      };
      updated.acquisitionEligibility = evaluateAcquisitionEligibility(updated);
      const saved = upsertCatalogMovie(updated);

      return res.json({
        movie: saved,
        probe: {
          reachable: true,
          httpStatus: headResp.status,
          contentType,
          contentLengthBytes: detectedSize,
          finalCheckedHost: new URL(currentUrl).hostname,
        },
      });
    } catch (err: any) {
      return handleOfflineFlixError(res, err, "Failed to verify media source URL.");
    }
  }
);
