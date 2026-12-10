const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

function request(port, method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload) {
      reqHeaders["Content-Type"] = "application/json";
      reqHeaders["Content-Length"] = Buffer.byteLength(payload);
    }
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {
            // raw text
          }
          resolve({ status: res.statusCode, headers: res.headers, data, json });
        });
      }
    );
    req.on("error", reject);
    req.setTimeout(8000, () => {
      req.destroy(new Error("Request timeout"));
    });
    if (payload) req.write(payload);
    req.end();
  });
}

async function waitForServer(port) {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await request(port, "GET", "/api/health");
      if (res.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Test server on port ${port} failed to start`);
}

function startServer(envOverrides) {
  const proc = spawn("node", ["dist/server.cjs"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "production",
      ...envOverrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return proc;
}

async function stopServer(proc) {
  if (!proc || proc.killed) return;
  proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 300));
  if (!proc.killed) proc.kill("SIGKILL");
}

async function run() {
  let passed = 0;
  let total = 0;
  function assert(cond, label) {
    total += 1;
    if (cond) {
      console.log(`[PASS] ${label}`);
      passed += 1;
    } else {
      console.error(`[FAIL] ${label}`);
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "offlineflix-test-"));
  const dbPath = path.join(tmpDir, "catalog.json");
  const corruptDbPath = path.join(tmpDir, "corrupt_catalog.json");
  fs.writeFileSync(corruptDbPath, "{ NOT VALID JSON !!!", "utf-8");

  const PORT_MAIN = 3491;
  const PORT_UNCONFIGURED = 3492;
  const PORT_DB_FAIL = 3493;
  const TEST_PROVIDER_TOKEN = "offlineflix_test_bearer_token_9f8a7b6c5d4e3f2a1b";
  const TEST_ADMIN_SECRET = "offlineflix_test_admin_secret_1a2b3c4d5e6f7a8b";

  let mainProc;
  let unconfiguredProc;
  let dbFailProc;

  try {
    console.log("====================================================");
    console.log("  OFFLINEFLIX PROVIDER API VERIFICATION SUITE       ");
    console.log("====================================================");

    // 1. Test server with valid env & empty catalog
    mainProc = startServer({
      PORT: String(PORT_MAIN),
      OFFLINEFLIX_DB_PATH: dbPath,
      OFFLINEFLIX_PROVIDER_TOKEN: TEST_PROVIDER_TOKEN,
      ADMIN_API_SECRET: TEST_ADMIN_SECRET,
    });
    await waitForServer(PORT_MAIN);

    // Unauthorized manifest checks
    const noTokenManifest = await request(PORT_MAIN, "GET", "/api/offlineflix/manifest");
    assert(noTokenManifest.status === 401, "Manifest rejects missing Bearer token (401)");

    const badTokenManifest = await request(PORT_MAIN, "GET", "/api/offlineflix/manifest", {
      Authorization: "Bearer wrong-token",
    });
    assert(badTokenManifest.status === 403, "Manifest rejects invalid Bearer token (403)");

    // Empty catalog manifest response
    const emptyManifest = await request(PORT_MAIN, "GET", "/api/offlineflix/manifest", {
      Authorization: `Bearer ${TEST_PROVIDER_TOKEN}`,
    });
    assert(emptyManifest.status === 200, "Manifest responds 200 with valid Bearer token");
    assert(emptyManifest.json?.provider === "OFFLINEFLIX_PROVIDER", "Manifest includes provider: OFFLINEFLIX_PROVIDER");
    assert(emptyManifest.json?.version === 1, "Manifest includes version: 1");
    assert(Array.isArray(emptyManifest.json?.movies) && emptyManifest.json.movies.length === 0, "Empty catalog returns movies: [] without inventing movies");
    assert(emptyManifest.json?.transferPolicy?.autoTransferEnabled === false, "Auto Cloudflare R2 transfer is disabled by default");

    // Admin auth bypass resistance checks
    const forgedEmailAdmin = await request(PORT_MAIN, "GET", "/api/offlineflix/admin/movies", {
      "x-admin-email": "joshuaocansey731@gmail.com",
    });
    assert(forgedEmailAdmin.status === 401, "Forged x-admin-email header is rejected without Bearer JWT or secret (401)");

    const invalidJwtAdmin = await request(PORT_MAIN, "GET", "/api/offlineflix/admin/movies", {
      Authorization: "Bearer invalid.jwt.token.value_with_enough_length_to_test",
    });
    assert(invalidJwtAdmin.status === 401, "Invalid Bearer JWT on admin endpoint is rejected (401)");

    const adminHeaders = { "x-admin-secret": TEST_ADMIN_SECRET };

    // Invalid media URLs & SSRF/scraper rejection
    const ssrfUrlCreate = await request(PORT_MAIN, "POST", "/api/offlineflix/admin/movies", adminHeaders, {
      title: "SSRF Test",
      mediaSourceUrl: "https://127.0.0.1/secret.mp4",
      distributionRights: { rightsHolder: "Owner", licenseType: "owned_original", evidenceUrlOrRef: "doc-1", rightsVerified: true },
    });
    assert(ssrfUrlCreate.status === 400, "Rejects loopback/SSRF media URL (400)");

    const httpUrlCreate = await request(PORT_MAIN, "POST", "/api/offlineflix/admin/movies", adminHeaders, {
      title: "Insecure HTTP Test",
      mediaSourceUrl: "http://archive.org/download/night_of_the_living_dead_dvd/Night.mp4",
      distributionRights: { rightsHolder: "Owner", licenseType: "public_domain", evidenceUrlOrRef: "doc-1", rightsVerified: true },
    });
    assert(httpUrlCreate.status === 400, "Rejects non-HTTPS media URL (400)");

    const scraperUrlCreate = await request(PORT_MAIN, "POST", "/api/offlineflix/admin/movies", adminHeaders, {
      title: "Unauthorized Scraper Test",
      mediaSourceUrl: "https://vidsrc.to/embed/movie/tt0063350.mp4",
      distributionRights: { rightsHolder: "Owner", licenseType: "public_domain", evidenceUrlOrRef: "doc-1", rightsVerified: true },
    });
    assert(scraperUrlCreate.status === 400, "Rejects unverified scraper domain media URL (400)");

    const nonVideoCreate = await request(PORT_MAIN, "POST", "/api/offlineflix/admin/movies", adminHeaders, {
      title: "Non Video URL",
      mediaSourceUrl: "https://archive.org/details/night_of_the_living_dead_dvd",
      distributionRights: { rightsHolder: "Owner", licenseType: "public_domain", evidenceUrlOrRef: "doc-1", rightsVerified: true },
    });
    assert(nonVideoCreate.status === 400, "Rejects non-video-file media URL (400)");

    // Rights enforcement: Approval must never override missing distribution rights
    const unverifiedRightsCreate = await request(PORT_MAIN, "POST", "/api/offlineflix/admin/movies", adminHeaders, {
      id: "unverified_film",
      title: "Unverified Rights Film",
      releaseYear: 1968,
      mediaSourceUrl: "https://archive.org/download/night_of_the_living_dead_dvd/Night.mp4",
      distributionRights: {
        rightsHolder: "",
        licenseType: "public_domain",
        evidenceUrlOrRef: "",
        rightsVerified: false,
      },
    });
    assert(unverifiedRightsCreate.status === 201, "Saves unverified rights draft as pending (201)");

    const approveWithoutRights = await request(
      PORT_MAIN,
      "POST",
      "/api/offlineflix/admin/movies/unverified_film/approve",
      adminHeaders
    );
    assert(approveWithoutRights.status === 400, "Approval blocked when distribution rights are missing/unverified (400)");
    assert(approveWithoutRights.json?.code === "MISSING_DISTRIBUTION_RIGHTS", "Returns MISSING_DISTRIBUTION_RIGHTS code");

    // Authorized rights-verified entry lifecycle
    const sampleChecksum = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const verifiedCreate = await request(PORT_MAIN, "POST", "/api/offlineflix/admin/movies", adminHeaders, {
      id: "night_of_the_living_dead_1968",
      title: "Night of the Living Dead",
      releaseYear: 1968,
      description: "Public domain horror classic.",
      genre: ["Horror", "Classic"],
      posterUrl: "https://archive.org/download/night_of_the_living_dead_dvd/night_of_the_living_dead_dvd.thumbs/Night_000300.jpg",
      language: "English",
      videoFormat: "mp4",
      fileSizeBytes: 512000000,
      mediaSourceUrl: "https://archive.org/download/night_of_the_living_dead_dvd/Night.mp4",
      fileChecksum: sampleChecksum,
      distributionRights: {
        rightsHolder: "Public Domain (Image Ten, 1968 US copyright notice omission)",
        licenseType: "public_domain",
        evidenceUrlOrRef: "https://archive.org/details/night_of_the_living_dead_dvd",
        rightsVerified: true,
      },
    });
    assert(verifiedCreate.status === 201, "Registers rights-verified movie as pending (201)");

    // Pending movie must NOT be in manifest or accessible via media/:id yet
    const pendingManifest = await request(PORT_MAIN, "GET", "/api/offlineflix/manifest", {
      Authorization: `Bearer ${TEST_PROVIDER_TOKEN}`,
    });
    assert(pendingManifest.json?.movies?.length === 0, "Pending movie is excluded from manifest before admin approval");

    const pendingMediaAccess = await request(
      PORT_MAIN,
      "GET",
      "/api/offlineflix/media/night_of_the_living_dead_1968",
      { Authorization: `Bearer ${TEST_PROVIDER_TOKEN}` }
    );
    assert(pendingMediaAccess.status === 403, "Pending movie media endpoint denies access (403)");

    // Unauthenticated media access check
    const unauthMediaAccess = await request(
      PORT_MAIN,
      "GET",
      "/api/offlineflix/media/night_of_the_living_dead_1968"
    );
    assert(unauthMediaAccess.status === 401, "Unauthenticated media file request is denied (401)");

    // Approve movie -> appears in manifest
    const approveRes = await request(
      PORT_MAIN,
      "POST",
      "/api/offlineflix/admin/movies/night_of_the_living_dead_1968/approve",
      adminHeaders
    );
    assert(approveRes.status === 200 && approveRes.json?.movie?.acquisitionEligibility?.eligible === true, "Approved rights-verified movie becomes eligible (200)");

    const activeManifest = await request(PORT_MAIN, "GET", "/api/offlineflix/manifest", {
      Authorization: `Bearer ${TEST_PROVIDER_TOKEN}`,
    });
    assert(activeManifest.status === 200 && activeManifest.json?.movies?.length === 1, "Manifest serves 1 eligible approved movie");
    const entry = activeManifest.json?.movies?.[0];
    assert(
      entry?.id === "night_of_the_living_dead_1968" &&
      entry?.title === "Night of the Living Dead" &&
      entry?.releaseYear === 1968 &&
      entry?.checksum?.value === sampleChecksum &&
      String(entry?.downloadUrl || "").includes("/api/offlineflix/media/night_of_the_living_dead_1968"),
      "Manifest movie payload matches required schema fields cleanly"
    );

    // Disable movie -> immediately removed from manifest & media locked
    const disableRes = await request(
      PORT_MAIN,
      "POST",
      "/api/offlineflix/admin/movies/night_of_the_living_dead_1968/availability",
      adminHeaders,
      { availability: "disabled" }
    );
    assert(disableRes.status === 200 && disableRes.json?.movie?.providerAvailability === "disabled", "Admin can disable movie distribution");

    const disabledManifest = await request(PORT_MAIN, "GET", "/api/offlineflix/manifest", {
      Authorization: `Bearer ${TEST_PROVIDER_TOKEN}`,
    });
    assert(disabledManifest.json?.movies?.length === 0, "Disabled movie is excluded from manifest");

    const disabledMediaAccess = await request(
      PORT_MAIN,
      "GET",
      "/api/offlineflix/media/night_of_the_living_dead_1968",
      { Authorization: `Bearer ${TEST_PROVIDER_TOKEN}` }
    );
    assert(disabledMediaAccess.status === 403, "Disabled movie media download is blocked (403)");

    // Reject movie -> excluded & rejected status persisted
    const rejectRes = await request(
      PORT_MAIN,
      "POST",
      "/api/offlineflix/admin/movies/night_of_the_living_dead_1968/reject",
      adminHeaders,
      { reason: "Distribution revoked for audit test" }
    );
    assert(rejectRes.status === 200 && rejectRes.json?.movie?.authorizationStatus === "rejected", "Admin can reject movie distribution");

    // 2. Test server without OFFLINEFLIX_PROVIDER_TOKEN (must fail closed 503)
    unconfiguredProc = startServer({
      PORT: String(PORT_UNCONFIGURED),
      OFFLINEFLIX_DB_PATH: dbPath,
      OFFLINEFLIX_PROVIDER_TOKEN: "",
      ADMIN_API_SECRET: TEST_ADMIN_SECRET,
    });
    await waitForServer(PORT_UNCONFIGURED);
    const unconfiguredManifest = await request(PORT_UNCONFIGURED, "GET", "/api/offlineflix/manifest", {
      Authorization: `Bearer ${TEST_PROVIDER_TOKEN}`,
    });
    assert(unconfiguredManifest.status === 503, "Fail-closed when OFFLINEFLIX_PROVIDER_TOKEN is unset (503)");

    // 3. Test database failure / corruption returns real 500 error (never fake success)
    dbFailProc = startServer({
      PORT: String(PORT_DB_FAIL),
      OFFLINEFLIX_DB_PATH: corruptDbPath,
      OFFLINEFLIX_PROVIDER_TOKEN: TEST_PROVIDER_TOKEN,
      ADMIN_API_SECRET: TEST_ADMIN_SECRET,
    });
    await waitForServer(PORT_DB_FAIL);
    const dbErrManifest = await request(PORT_DB_FAIL, "GET", "/api/offlineflix/manifest", {
      Authorization: `Bearer ${TEST_PROVIDER_TOKEN}`,
    });
    assert(dbErrManifest.status === 500 && dbErrManifest.json?.code === "DATABASE_ERROR", "Database failure returns real 500 DATABASE_ERROR instead of fake success");
  } finally {
    await stopServer(mainProc);
    await stopServer(unconfiguredProc);
    await stopServer(dbFailProc);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }

  console.log("====================================================");
  console.log(`OFFLINEFLIX SUITE COMPLETE: ${passed} / ${total} tests passed`);
  console.log("====================================================");
  process.exit(passed === total ? 0 : 1);
}

run().catch((err) => {
  console.error("Test suite fatal error:", err);
  process.exit(1);
});
