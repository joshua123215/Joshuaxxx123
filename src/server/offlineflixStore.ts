import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  OfflineFlixMovieRecord,
  evaluateAcquisitionEligibility,
} from "./offlineflixValidation.js";

export interface OfflineFlixCatalogDatabase {
  schemaVersion: 1;
  provider: "OFFLINEFLIX_PROVIDER";
  createdAt: string;
  updatedAt: string;
  movies: OfflineFlixMovieRecord[];
}

export class OfflineFlixDbError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = "OfflineFlixDbError";
    this.statusCode = statusCode;
  }
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), "data");
const DEFAULT_DB_FILE = path.join(DEFAULT_DATA_DIR, "offlineflix_catalog.json");

export function resolveCatalogDbPath(): string {
  const custom = (process.env.OFFLINEFLIX_DB_PATH || "").trim();
  if (!custom) return DEFAULT_DB_FILE;
  return path.resolve(custom);
}

function createInitialDb(): OfflineFlixCatalogDatabase {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    provider: "OFFLINEFLIX_PROVIDER",
    createdAt: now,
    updatedAt: now,
    movies: [],
  };
}

function runMigrations(raw: any): OfflineFlixCatalogDatabase {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new OfflineFlixDbError("Corrupted OFFLINEFLIX catalog database structure.");
  }

  const schemaVersion = typeof raw.schemaVersion === "number" ? raw.schemaVersion : 1;
  if (schemaVersion !== 1) {
    throw new OfflineFlixDbError(`Unsupported OFFLINEFLIX schema version: ${schemaVersion}`);
  }

  if (!Array.isArray(raw.movies)) {
    throw new OfflineFlixDbError("Corrupted OFFLINEFLIX catalog: 'movies' must be an array.");
  }

  const normalizedMovies: OfflineFlixMovieRecord[] = raw.movies.map((m: OfflineFlixMovieRecord) => ({
    ...m,
    acquisitionEligibility: evaluateAcquisitionEligibility(m),
  }));

  return {
    schemaVersion: 1,
    provider: "OFFLINEFLIX_PROVIDER",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
    movies: normalizedMovies,
  };
}

export function readCatalogDatabase(): OfflineFlixCatalogDatabase {
  const dbPath = resolveCatalogDbPath();
  const dir = path.dirname(dbPath);

  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(dbPath)) {
      const initial = createInitialDb();
      writeCatalogDatabase(initial);
      return initial;
    }

    const rawText = fs.readFileSync(dbPath, "utf-8");
    const parsed = JSON.parse(rawText);
    return runMigrations(parsed);
  } catch (err: any) {
    if (err instanceof OfflineFlixDbError) throw err;
    throw new OfflineFlixDbError(
      `Database read failed: ${err?.message || "Unable to read catalog database."}`,
      500
    );
  }
}

export function writeCatalogDatabase(db: OfflineFlixCatalogDatabase): OfflineFlixCatalogDatabase {
  const dbPath = resolveCatalogDbPath();
  const dir = path.dirname(dbPath);

  const nextDb: OfflineFlixCatalogDatabase = {
    ...db,
    schemaVersion: 1,
    provider: "OFFLINEFLIX_PROVIDER",
    updatedAt: new Date().toISOString(),
    movies: db.movies.map((m) => ({
      ...m,
      acquisitionEligibility: evaluateAcquisitionEligibility(m),
    })),
  };

  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = path.join(
      dir,
      `.offlineflix_catalog.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`
    );
    fs.writeFileSync(tmpPath, JSON.stringify(nextDb, null, 2), "utf-8");
    fs.renameSync(tmpPath, dbPath);
    return nextDb;
  } catch (err: any) {
    throw new OfflineFlixDbError(
      `Database write failed: ${err?.message || "Unable to persist catalog database."}`,
      500
    );
  }
}

export function getAllCatalogMovies(): OfflineFlixMovieRecord[] {
  const db = readCatalogDatabase();
  return [...db.movies].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function getCatalogMovieById(movieId: string): OfflineFlixMovieRecord | null {
  const db = readCatalogDatabase();
  return db.movies.find((m) => m.id === movieId) || null;
}

export function upsertCatalogMovie(record: OfflineFlixMovieRecord): OfflineFlixMovieRecord {
  const db = readCatalogDatabase();
  const computed: OfflineFlixMovieRecord = {
    ...record,
    acquisitionEligibility: evaluateAcquisitionEligibility(record),
    updatedAt: new Date().toISOString(),
  };

  const idx = db.movies.findIndex((m) => m.id === computed.id);
  if (idx >= 0) {
    db.movies[idx] = computed;
  } else {
    db.movies.push(computed);
  }

  writeCatalogDatabase(db);
  return computed;
}

export function getEligibleCatalogMovies(): OfflineFlixMovieRecord[] {
  const db = readCatalogDatabase();
  return db.movies.filter((m) => {
    const check = evaluateAcquisitionEligibility(m);
    return (
      check.eligible &&
      m.authorizationStatus === "approved" &&
      m.providerAvailability === "available" &&
      m.distributionRights?.rightsVerified === true
    );
  });
}
