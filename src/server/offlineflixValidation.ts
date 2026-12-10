import dns from "dns/promises";
import net from "net";
import { isSafePublicUrl } from "./security.js";

export type LicenseType =
  | "public_domain"
  | "creative_commons"
  | "direct_license"
  | "owned_original";

export type AuthorizationStatus = "pending" | "approved" | "rejected";
export type ProviderAvailability = "available" | "disabled" | "unavailable";
export type MediaLocationType = "external_https" | "local_verified";

export interface DistributionRights {
  rightsHolder: string;
  licenseType: LicenseType;
  evidenceUrlOrRef: string;
  rightsVerified: boolean;
}

export interface OfflineFlixMovieRecord {
  id: string;
  title: string;
  releaseYear: number | null;
  description: string;
  genre: string[];
  posterUrl: string | null;
  language: string;
  videoFormat: string;
  fileSizeBytes: number | null;
  fileLocationType: MediaLocationType;
  mediaSourceUrl: string;
  fileChecksum: {
    algorithm: "sha256";
    value: string;
  } | null;
  distributionRights: DistributionRights;
  authorizationStatus: AuthorizationStatus;
  providerAvailability: ProviderAvailability;
  acquisitionEligibility: {
    eligible: boolean;
    reasons: string[];
  };
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

const VALID_LICENSE_TYPES: LicenseType[] = [
  "public_domain",
  "creative_commons",
  "direct_license",
  "owned_original",
];

const ALLOWED_VIDEO_FORMATS = new Set(["mp4", "mkv", "webm", "mov", "m4v"]);

// Explicitly disallow third-party piracy/embed scrapers or torrent links in the OFFLINEFLIX manifest
const UNVERIFIED_OR_SCRAPER_HOSTS = [
  "vidlink.pro",
  "2embed.cc",
  "vidsrc.to",
  "autoembed.co",
  "moviesapi.to",
  "apibay.org",
  "thepiratebay.org",
  "movies-api.accel.li",
  "yts.mx",
  "yts.lt",
];

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === "::1" || norm === "::") return true;
    if (norm.startsWith("fe80:") || norm.startsWith("fc") || norm.startsWith("fd")) return true;
    if (norm.startsWith("::ffff:")) {
      const mappedV4 = norm.slice(7);
      return isPrivateOrReservedIp(mappedV4);
    }
    return false;
  }
  return true;
}

export function validateMediaSourceUrlSyntax(
  rawUrl: unknown,
  opts: { allowVideoExtensionsOnly?: boolean } = {}
): { ok: boolean; url?: string; error?: string } {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { ok: false, error: "Media URL is required." };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    return { ok: false, error: "Media URL exceeds maximum allowed length." };
  }

  const safety = isSafePublicUrl(trimmed);
  if (!safety.safe || !safety.parsedUrl) {
    return { ok: false, error: safety.reason || "Invalid or unsafe URL." };
  }

  const parsed = safety.parsedUrl;
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTPS URLs are permitted for authorized OFFLINEFLIX media." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    UNVERIFIED_OR_SCRAPER_HOSTS.some(
      (blocked) => host === blocked || host.endsWith(`.${blocked}`)
    )
  ) {
    return {
      ok: false,
      error: `Unauthorized or unverified media source host (${host}) is not permitted.`,
    };
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (lowerPath.endsWith(".torrent") || lowerPath.includes("magnet:")) {
    return { ok: false, error: "Torrent or magnet sources are rejected." };
  }

  if (opts.allowVideoExtensionsOnly) {
    const ext = lowerPath.split(".").pop() || "";
    if (!ALLOWED_VIDEO_FORMATS.has(ext)) {
      return {
        ok: false,
        error: "Media URL must reference a direct video file (.mp4, .mkv, .webm, .mov, or .m4v).",
      };
    }
  }

  return { ok: true, url: parsed.toString() };
}

export async function verifyPublicDnsResolution(rawUrl: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host)) {
      if (isPrivateOrReservedIp(host)) {
        return { ok: false, error: `Private/reserved IP target (${host}) is prohibited.` };
      }
      return { ok: true };
    }

    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, error: `Could not resolve hostname: ${host}` };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          ok: false,
          error: `Hostname ${host} resolved to a prohibited internal/private IP address.`,
        };
      }
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: `DNS validation failed: ${err?.message || "unresolvable host"}` };
  }
}

export function validateOptionalPosterUrl(rawUrl: unknown): { ok: boolean; url: string | null; error?: string } {
  if (rawUrl === undefined || rawUrl === null || String(rawUrl).trim() === "") {
    return { ok: true, url: null };
  }
  const syntax = validateMediaSourceUrlSyntax(rawUrl, { allowVideoExtensionsOnly: false });
  if (!syntax.ok) {
    return { ok: false, url: null, error: `Invalid poster URL: ${syntax.error}` };
  }
  return { ok: true, url: syntax.url || null };
}

export function validateSha256Checksum(
  rawChecksum: unknown
): { ok: boolean; checksum: { algorithm: "sha256"; value: string } | null; error?: string } {
  if (rawChecksum === undefined || rawChecksum === null || String(rawChecksum).trim() === "") {
    return { ok: true, checksum: null };
  }
  const clean = String(rawChecksum).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) {
    return { ok: false, checksum: null, error: "File checksum must be a valid 64-character SHA-256 hex digest." };
  }
  return { ok: true, checksum: { algorithm: "sha256", value: clean } };
}

export function validateDistributionRights(input: any): {
  ok: boolean;
  rights?: DistributionRights;
  error?: string;
} {
  const rawLicense = typeof input?.licenseType === "string" ? input.licenseType.trim() : "";
  const licenseType: LicenseType = VALID_LICENSE_TYPES.includes(rawLicense as LicenseType)
    ? (rawLicense as LicenseType)
    : "public_domain";

  const rightsHolder = typeof input?.rightsHolder === "string" ? input.rightsHolder.trim().slice(0, 160) : "";
  const evidenceUrlOrRef =
    typeof input?.evidenceUrlOrRef === "string" ? input.evidenceUrlOrRef.trim().slice(0, 512) : "";
  const rightsVerified = Boolean(input?.rightsVerified);

  if (rightsVerified) {
    if (!VALID_LICENSE_TYPES.includes(rawLicense as LicenseType)) {
      return { ok: false, error: "A valid licenseType is required to verify distribution rights." };
    }
    if (!rightsHolder) {
      return { ok: false, error: "rightsHolder is required when rightsVerified is true." };
    }
    if (!evidenceUrlOrRef) {
      return { ok: false, error: "evidenceUrlOrRef (license proof or owner record) is required." };
    }
    if (/^https?:\/\//i.test(evidenceUrlOrRef)) {
      const check = isSafePublicUrl(evidenceUrlOrRef);
      if (!check.safe) {
        return { ok: false, error: `Invalid rights evidence URL: ${check.reason}` };
      }
    }
  }

  return {
    ok: true,
    rights: {
      rightsHolder,
      licenseType,
      evidenceUrlOrRef,
      rightsVerified,
    },
  };
}

export function evaluateAcquisitionEligibility(
  record: Pick<
    OfflineFlixMovieRecord,
    | "mediaSourceUrl"
    | "videoFormat"
    | "distributionRights"
    | "authorizationStatus"
    | "providerAvailability"
  >
): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (!record.distributionRights?.rightsVerified) {
    reasons.push("Missing verified distribution rights");
  }
  if (!record.distributionRights?.rightsHolder?.trim()) {
    reasons.push("Missing rights holder attribution");
  }
  if (!record.distributionRights?.evidenceUrlOrRef?.trim()) {
    reasons.push("Missing license evidence or ownership reference");
  }
  if (record.authorizationStatus !== "approved") {
    reasons.push(`Authorization status is '${record.authorizationStatus}' (must be 'approved')`);
  }
  if (record.providerAvailability !== "available") {
    reasons.push(`Provider availability is '${record.providerAvailability}' (must be 'available')`);
  }
  const urlCheck = validateMediaSourceUrlSyntax(record.mediaSourceUrl, {
    allowVideoExtensionsOnly: true,
  });
  if (!urlCheck.ok) {
    reasons.push(urlCheck.error || "Invalid media source URL");
  }
  if (!ALLOWED_VIDEO_FORMATS.has((record.videoFormat || "").toLowerCase())) {
    reasons.push("Unsupported video format");
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

export function sanitizeMovieId(raw: unknown, titleFallback = ""): string {
  const base =
    typeof raw === "string" && raw.trim()
      ? raw.trim()
      : titleFallback.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return base
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}
