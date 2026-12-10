import fs from "fs";
import path from "path";

export interface DeliveryStatsData {
  startedAt: string;
  lastUpdatedAt: string;
  totalPageVisits: number;
  totalApiRequests: number;
  newsFeedsDelivered: number;
  newsArticlesDelivered: number;
  newsSearchesDelivered: number;
  movieCatalogDelivered: number;
  movieQueriesDelivered: number;
  movieTrailersDelivered: number;
  movieRecommendationsDelivered: number;
  movieDownloadsDelivered: number;
  driveSavesInitiated: number;
  imagesProxied: number;
  promoCopyGenerated: number;
  categoryDeliveries: Record<string, number>;
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const STATS_FILE = path.join(DATA_DIR, "delivery_metrics.json");

const defaultStats = (): DeliveryStatsData => ({
  startedAt: new Date().toISOString(),
  lastUpdatedAt: new Date().toISOString(),
  totalPageVisits: 0,
  totalApiRequests: 0,
  newsFeedsDelivered: 0,
  newsArticlesDelivered: 0,
  newsSearchesDelivered: 0,
  movieCatalogDelivered: 0,
  movieQueriesDelivered: 0,
  movieTrailersDelivered: 0,
  movieRecommendationsDelivered: 0,
  movieDownloadsDelivered: 0,
  driveSavesInitiated: 0,
  imagesProxied: 0,
  promoCopyGenerated: 0,
  categoryDeliveries: {},
});

let stats: DeliveryStatsData = defaultStats();
let persistTimer: NodeJS.Timeout | null = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch {
      // ignore
    }
  }
}

function loadDeliveryStats() {
  try {
    ensureDir();
    if (fs.existsSync(STATS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATS_FILE, "utf-8"));
      stats = {
        ...defaultStats(),
        ...parsed,
        categoryDeliveries: {
          ...(parsed?.categoryDeliveries || {}),
        },
      };
    }
  } catch (err) {
    console.warn("[DeliveryStats] Failed to load saved metrics:", (err as Error)?.message);
  }
}

function schedulePersist() {
  stats.lastUpdatedAt = new Date().toISOString();
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      ensureDir();
      fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2), "utf-8");
    } catch (err) {
      console.warn("[DeliveryStats] Failed to persist metrics:", (err as Error)?.message);
    }
  }, 1500);
}

loadDeliveryStats();

export function recordPageVisit() {
  stats.totalPageVisits += 1;
  schedulePersist();
}

export function recordApiRequest() {
  stats.totalApiRequests += 1;
  schedulePersist();
}

export function recordNewsDelivery(category: string, articleCount: number) {
  stats.newsFeedsDelivered += 1;
  stats.newsArticlesDelivered += Math.max(0, articleCount);
  const key = (category || "Top Stories").slice(0, 40);
  stats.categoryDeliveries[key] = (stats.categoryDeliveries[key] || 0) + Math.max(1, articleCount);
  schedulePersist();
}

export function recordNewsSearchDelivery(resultCount: number) {
  stats.newsSearchesDelivered += 1;
  stats.newsArticlesDelivered += Math.max(0, resultCount);
  schedulePersist();
}

export function recordMovieCatalogDelivery(movieCount: number) {
  stats.movieCatalogDelivered += 1;
  stats.movieQueriesDelivered += Math.max(0, movieCount);
  schedulePersist();
}

export function recordMovieLookup() {
  stats.movieQueriesDelivered += 1;
  schedulePersist();
}

export function recordMovieTrailerLookup() {
  stats.movieTrailersDelivered += 1;
  schedulePersist();
}

export function recordMovieRecommendations(count: number) {
  stats.movieRecommendationsDelivered += Math.max(1, count);
  schedulePersist();
}

export function recordMovieDownload() {
  stats.movieDownloadsDelivered += 1;
  schedulePersist();
}

export function recordDriveSaveInitiated() {
  stats.driveSavesInitiated += 1;
  schedulePersist();
}

export function recordImageProxied() {
  stats.imagesProxied += 1;
  schedulePersist();
}

export function recordPromoCopyGenerated() {
  stats.promoCopyGenerated += 1;
  schedulePersist();
}

export function getDeliveryStats(): DeliveryStatsData {
  return {
    ...stats,
    categoryDeliveries: { ...stats.categoryDeliveries },
  };
}
