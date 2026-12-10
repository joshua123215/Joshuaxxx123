import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Request, Response, NextFunction } from "express";
import { isAuthorizedAdminEmail, logSecurityEvent } from "./security.js";

interface DecodedJwt {
  header: { alg?: string; kid?: string; typ?: string };
  payload: Record<string, any>;
  signingInput: string;
  signature: Buffer;
}

let cachedProjectId: string | null = null;
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  if (process.env.FIREBASE_PROJECT_ID) {
    cachedProjectId = process.env.FIREBASE_PROJECT_ID.trim();
    return cachedProjectId;
  }
  try {
    const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
    if (parsed?.projectId) {
      cachedProjectId = String(parsed.projectId).trim();
      return cachedProjectId;
    }
  } catch {
    // ignore
  }
  return "";
}

function base64UrlToBuffer(str: string): Buffer {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

function decodeJwt(token: string): DecodedJwt | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(base64UrlToBuffer(parts[0]).toString("utf-8"));
    const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString("utf-8"));
    const signature = base64UrlToBuffer(parts[2]);
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature,
    };
  } catch {
    return null;
  }
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (Object.keys(cachedCerts).length > 0 && now < certsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com",
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) {
    throw new Error(`Unable to load Google token verification keys (HTTP ${res.status})`);
  }
  const data = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.max(60, parseInt(maxAgeMatch[1], 10)) : 3600;
  cachedCerts = data;
  certsExpiresAt = now + ttlSec * 1000;
  return cachedCerts;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
  const projectId = getFirebaseProjectId();
  if (!projectId) return null;

  const decoded = decodeJwt(idToken);
  if (!decoded) return null;

  const { header, payload, signingInput, signature } = decoded;
  if (header.alg !== "RS256" || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== "string" || !payload.sub.trim()) return null;

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(signingInput);
  verifier.end();
  const isValidSig = verifier.verify(certPem, signature);
  if (!isValidSig) return null;

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const emailVerified = Boolean(payload.email_verified);
  if (!email) return null;

  return {
    uid: payload.sub,
    email,
    emailVerified,
  };
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Strict server-side Admin authentication for OFFLINEFLIX routes.
 * Accepts ONLY:
 *   1. Server-configured `x-admin-secret` matching `process.env.ADMIN_API_SECRET`
 *   2. Cryptographically verified Firebase ID token (`Authorization: Bearer <idToken>`)
 *      belonging to an authorized admin email with `email_verified === true`.
 * Forged `x-admin-email` headers are strictly rejected.
 */
export async function requireStrictAdminAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const configuredSecret = (process.env.ADMIN_API_SECRET || "").trim();
    const secretHeader = typeof req.headers["x-admin-secret"] === "string"
      ? req.headers["x-admin-secret"].trim()
      : "";

    if (configuredSecret && secretHeader && timingSafeStringEqual(secretHeader, configuredSecret)) {
      (req as any).adminActor = "api-secret";
      return next();
    }

    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      logSecurityEvent("OFFLINEFLIX_ADMIN_MISSING_AUTH", {
        path: req.path,
        ip: req.ip,
        method: req.method,
      }, "warn");
      return res.status(401).json({
        error: "Server-side authentication required. Sign in as an administrator.",
        code: "ADMIN_TOKEN_REQUIRED",
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token || token.length < 32) {
      return res.status(401).json({
        error: "Invalid authentication token.",
        code: "INVALID_AUTH_TOKEN",
      });
    }

    const verified = await verifyFirebaseIdToken(token);
    if (!verified) {
      logSecurityEvent("OFFLINEFLIX_ADMIN_INVALID_JWT", {
        path: req.path,
        ip: req.ip,
      }, "warn");
      return res.status(401).json({
        error: "Expired or invalid authentication session. Please sign in again.",
        code: "INVALID_AUTH_TOKEN",
      });
    }

    if (!verified.emailVerified || !isAuthorizedAdminEmail(verified.email)) {
      logSecurityEvent("OFFLINEFLIX_ADMIN_FORBIDDEN", {
        path: req.path,
        email: verified.email,
        ip: req.ip,
      }, "warn");
      return res.status(403).json({
        error: "Forbidden: administrator permissions are required.",
        code: "ADMIN_PERMISSION_REQUIRED",
      });
    }

    (req as any).adminActor = verified.email;
    return next();
  } catch (err: any) {
    console.error("[OfflineFlixAuth] Verification error:", err?.message || err);
    return res.status(500).json({
      error: "Authentication verification service temporarily unavailable.",
      code: "AUTH_VERIFICATION_ERROR",
    });
  }
}
