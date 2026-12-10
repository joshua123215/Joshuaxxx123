# OFFLINEFLIX Provider API Integration (`joshua123215/Joshuaxxx123`)

This service exposes an authenticated **OFFLINEFLIX Movie Provider API** integrated into the existing Global News Express + React deployment (`https://joshuaxxx123.onrender.com`), without altering existing news, user, Firestore, or movie-browsing features.

---

## 1. Endpoints

### `GET /api/offlineflix/manifest`
Returns the structured JSON manifest containing **only** movies that satisfy every eligibility rule:
1. Verified distribution rights (`distributionRights.rightsVerified === true`, non-empty `rightsHolder` and `evidenceUrlOrRef`)
2. Administrator approval (`authorizationStatus === "approved"`)
3. Active provider availability (`providerAvailability === "available"`)
4. Validated public HTTPS media file URL (`.mp4`, `.mkv`, `.webm`, `.mov`, `.m4v`), verified against SSRF/private DNS targets and excluding unverified/scraper domains

### `GET /api/offlineflix/media/:id`
Token-authenticated media streaming gateway used by OFFLINEFLIX to download eligible movies into its Cloudflare R2 bucket without exposing raw origin/storage credentials. Enforces `Range` header validation, SSRF/DNS re-verification on every redirect hop, and real-time eligibility checks.

### Admin Management Endpoints (`/api/offlineflix/admin/*`)
Protected by strict server-side authentication (`Authorization: Bearer <verified Firebase Admin ID Token>` or `x-admin-secret: <ADMIN_API_SECRET>`):
- `GET /api/offlineflix/admin/manifest-status` — Token readiness, counts, and sanitized manifest preview
- `GET /api/offlineflix/admin/movies` — List all catalog entries with eligibility reasons
- `POST /api/offlineflix/admin/movies` — Register or update a movie entry (starts as `pending`)
- `POST /api/offlineflix/admin/movies/:id/approve` — Approve entry (hard-blocked if rights are unverified)
- `POST /api/offlineflix/admin/movies/:id/reject` — Reject entry and set unavailable
- `POST /api/offlineflix/admin/movies/:id/availability` — Toggle `available` vs `disabled`
- `POST /api/offlineflix/admin/movies/:id/probe` — Perform a safe `HEAD` check to verify reachability and file size

---

## 2. Required Environment Variables

Set these exclusively on the server (Render Dashboard -> **Environment** -> never prefix with `VITE_`):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `OFFLINEFLIX_PROVIDER_TOKEN` | Yes | Shared high-entropy Bearer secret required by OFFLINEFLIX to read `/api/offlineflix/manifest` and `/api/offlineflix/media/:id`. Requests fail closed (`503`) if unset. |
| `ADMIN_API_SECRET` | Optional | Server-side secret for automated/CLI admin access via `x-admin-secret`. |
| `OFFLINEFLIX_DB_PATH` | Optional | Custom filesystem path for the catalog JSON store (defaults to `/app/data/offlineflix_catalog.json`; point to a Render Persistent Disk mount path if desired). |

---

## 3. Authentication Method

- **External OFFLINEFLIX Service -> Provider API:**
  Send HTTP header:
  ```http
  Authorization: Bearer <OFFLINEFLIX_PROVIDER_TOKEN>
  ```
  Verified on the server with `crypto.timingSafeEqual`. Query-string tokens are not accepted.
- **Administrator UI / Operations -> Admin API:**
  Requires a cryptographically verified Firebase Auth ID token (`RS256` signature verified against Google's public x509 certificates for `music-distributionj-app`) belonging to an authorized admin email (`joshuaocansey731@gmail.com` or `joshuaocansey66@gmail.com`) with `email_verified: true`, or a valid `x-admin-secret`.

---

## 4. Manifest Response Format

When no movies are registered or approved yet:
```json
{
  "provider": "OFFLINEFLIX_PROVIDER",
  "version": 1,
  "generatedAt": "2026-12-10T18:00:00.000Z",
  "transferPolicy": {
    "autoTransferEnabled": false,
    "targetBucketProvider": "cloudflare_r2_external",
    "verificationRequiredBeforeUpload": true
  },
  "count": 0,
  "movies": []
}
```

When eligible movies exist, each entry in `movies` has:
```json
{
  "id": "example_movie_id",
  "title": "Example Public Domain Film",
  "releaseYear": 1968,
  "description": "Movie synopsis...",
  "genre": ["Drama", "Classic"],
  "posterUrl": "https://example.org/poster.jpg",
  "language": "English",
  "videoFormat": "mp4",
  "fileSizeBytes": 734003200,
  "downloadUrl": "https://joshuaxxx123.onrender.com/api/offlineflix/media/example_movie_id",
  "availabilityStatus": "available",
  "checksum": {
    "algorithm": "sha256",
    "value": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
  },
  "rights": {
    "licenseType": "public_domain",
    "rightsHolder": "Rights Holder Name",
    "rightsVerified": true
  },
  "updatedAt": "2026-12-10T18:00:00.000Z"
}
```

---

## 5. Connecting Your Separate OFFLINEFLIX App (Cloudflare R2 Workflow)

1. Generate a 64-character random token and add it as `OFFLINEFLIX_PROVIDER_TOKEN` in Render -> **Environment** for `Joshuaxxx123`.
2. Add the same token as a server secret in your separate **OFFLINEFLIX** app.
3. Have OFFLINEFLIX fetch `GET https://joshuaxxx123.onrender.com/api/offlineflix/manifest` with header `Authorization: Bearer <OFFLINEFLIX_PROVIDER_TOKEN>`.
4. Verify in the Admin Dashboard (`#admin` -> **OFFLINEFLIX Provider Integration**) that candidate movies have `rightsVerified: true`, valid `checksum`, and `eligible: true` before triggering any R2 ingestion job in OFFLINEFLIX.
5. OFFLINEFLIX downloads each `downloadUrl` using the same `Authorization: Bearer` header and verifies the SHA-256 checksum (when present) before storing in Cloudflare R2.

---

## 6. Deployment & Verification

- Render uses the existing `Dockerfile` (`npm ci`, `npm run build` -> `dist/` + `dist/server.cjs`, `npm run start` -> `node dist/server.cjs`).
- After pushing these changes to `joshua123215/Joshuaxxx123` (`main`), Render auto-deploys `https://joshuaxxx123.onrender.com`.
- Run automated tests locally against the running server:
  ```bash
  node scripts/offlineflix-test.cjs
  node scripts/security-audit.cjs
  ```
