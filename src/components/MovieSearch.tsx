import React, { useState, useEffect, useCallback } from "react";
import {
  Search,
  Loader2,
  Play,
  Calendar,
  Film,
  X,
  ExternalLink,
  Video,
  Globe,
  Check,
  Copy,
  Link2,
  Share2,
} from "lucide-react";
import axios from "axios";
import CleanVideoPlayer from "./CleanVideoPlayer";
import NativeVideoPlayer from "./NativeVideoPlayer";
import { getArchiveMp4 } from "../utils/archiveApi";
import { copyTextToClipboard } from "../utils/clipboard";

interface Movie {
  imdbID: string;
  Title: string;
  Year: string;
  Poster: string;
  Type: string;
  ytTrailerCode?: string;
  Language?: string;
}

interface TrailerInfo {
  embedUrl: string | null;
  watchUrl: string;
  videoId: string | null;
}

const SERVERS = [
  {
    id: "vidlink",
    name: "Movie Box (HD)",
    url: (type: string, id: string) =>
      `https://vidlink.pro/${type === "series" ? "tv" : "movie"}/${id}?primaryColor=3B82F6&autoplay=true&lang=en&ds_lang=en&sub_lang=en`,
  },
  {
    id: "2embed",
    name: "2Embed (Fast)",
    url: (type: string, id: string) =>
      type === "series"
        ? `https://www.2embed.cc/embedtv/${id}&s=1&e=1&lang=en`
        : `https://www.2embed.cc/embed/${id}?lang=en`,
  },
  {
    id: "vidsrcto",
    name: "VidSrc To",
    url: (type: string, id: string) =>
      `https://vidsrc.to/embed/${type === "series" ? "tv" : "movie"}/${id}?ds_lang=en&lang=en`,
  },
  {
    id: "autoembed",
    name: "AutoEmbed",
    url: (type: string, id: string) =>
      type === "series"
        ? `https://autoembed.co/tv/imdb/${id}/1/1?lang=en`
        : `https://autoembed.co/movie/imdb/${id}?lang=en`,
  },
  {
    id: "vidspark",
    name: "VidSpark",
    url: (type: string, id: string) =>
      type === "series"
        ? `https://moviesapi.to/tv/${id}-1-1?lang=en`
        : `https://moviesapi.to/movie/${id}?lang=en`,
  },
];

function buildShareableMovieLink(movie: Movie): string {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://globalnews.site";
  const params = new URLSearchParams({
    id: movie.imdbID,
    title: movie.Title,
  });
  return `${origin}/#movies?${params.toString()}`;
}

function buildImdbLink(imdbID: string): string {
  return `https://www.imdb.com/title/${encodeURIComponent(imdbID)}/`;
}

function buildTrailerFallbackLink(movie: Movie): string {
  if (movie.ytTrailerCode) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(movie.ytTrailerCode)}`;
  }
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${movie.Title} ${movie.Year !== "N/A" ? movie.Year : ""} official trailer`
  )}`;
}

export default function MovieSearch() {
  const [searchQuery, setSearchQuery] = useState("");
  const [movies, setMovies] = useState<Movie[]>([]);
  const [sortMode, setSortMode] = useState<"popular" | "latest">("popular");
  const [englishOnly, setEnglishOnly] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState(false);
  const [playingMovieId, setPlayingMovieId] = useState<string | null>(null);
  const [playerServerId, setPlayerServerId] = useState<string>("vidlink");
  const [useDirectMp4, setUseDirectMp4] = useState<Record<string, boolean>>({});
  const [playingTrailerMovieId, setPlayingTrailerMovieId] = useState<string | null>(null);
  const [trailerModalMovie, setTrailerModalMovie] = useState<Movie | null>(null);
  const [trailerInfoMap, setTrailerInfoMap] = useState<Record<string, TrailerInfo>>({});
  const [loadingTrailers, setLoadingTrailers] = useState<Record<string, boolean>>({});
  const [directUrls, setDirectUrls] = useState<Record<string, string>>({});

  // Movie Links Modal & Copy States
  const [linksModalMovie, setLinksModalMovie] = useState<Movie | null>(null);
  const [modalArchiveLink, setModalArchiveLink] = useState<string | null>(null);
  const [loadingModalLinks, setLoadingModalLinks] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const handleCopyLink = async (url: string, key: string) => {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2500);
    }
  };

  const handleOpenLinksModal = async (movie: Movie) => {
    setLinksModalMovie(movie);
    setModalArchiveLink(directUrls[movie.imdbID] || null);
    setLoadingModalLinks(!directUrls[movie.imdbID]);

    if (!directUrls[movie.imdbID]) {
      try {
        const mp4Url = await getArchiveMp4(movie.Title);
        if (mp4Url) {
          setModalArchiveLink(mp4Url);
          setDirectUrls((prev) => ({ ...prev, [movie.imdbID]: mp4Url }));
        }
      } catch (err) {
        console.warn("Could not check direct video stream link:", err);
      } finally {
        setLoadingModalLinks(false);
      }
    }
  };

  const handleSwitchToNextServer = () => {
    const currentIndex = SERVERS.findIndex((s) => s.id === playerServerId);
    const nextIndex = (currentIndex + 1) % SERVERS.length;
    setPlayerServerId(SERVERS[nextIndex].id);
  };

  const handlePlayMovie = (movie: Movie) => {
    setPlayingTrailerMovieId(null);
    if (playingMovieId === movie.imdbID) {
      setPlayingMovieId(null);
      return;
    }

    setPlayingMovieId(movie.imdbID);

    // Check Archive.org direct stream link in background without blocking playback
    if (!directUrls[movie.imdbID]) {
      getArchiveMp4(movie.Title)
        .then((directUrl) => {
          if (directUrl) {
            setDirectUrls((prev) => ({ ...prev, [movie.imdbID]: directUrl }));
          }
        })
        .catch(() => {});
    }
  };

  const handlePlayTrailer = async (movie: Movie, isInline: boolean) => {
    if (trailerInfoMap[movie.imdbID]) {
      if (isInline) {
        setPlayingTrailerMovieId(movie.imdbID);
        setPlayingMovieId(null);
      } else {
        setTrailerModalMovie(movie);
      }
      return;
    }

    setLoadingTrailers((prev) => ({ ...prev, [movie.imdbID]: true }));
    const fallbackSearchUrl = buildTrailerFallbackLink(movie);
    let info: TrailerInfo = {
      embedUrl: null,
      watchUrl: fallbackSearchUrl,
      videoId: null,
    };

    try {
      const params = new URLSearchParams({
        title: movie.Title,
        year: movie.Year || "",
        imdbId: movie.imdbID || "",
        type: movie.Type || "movie",
        ytCode: movie.ytTrailerCode || "",
      });
      const res = await axios.get(`/api/movies/trailer?${params.toString()}`, { timeout: 10000 });
      if (res.data) {
        info = {
          embedUrl: res.data.embedUrl || null,
          watchUrl: res.data.watchUrl || fallbackSearchUrl,
          videoId: res.data.videoId || null,
        };
      }
    } catch (err) {
      console.warn("Could not resolve trailer:", err);
    }

    setTrailerInfoMap((prev) => ({ ...prev, [movie.imdbID]: info }));
    setLoadingTrailers((prev) => ({ ...prev, [movie.imdbID]: false }));

    if (isInline) {
      setPlayingTrailerMovieId(movie.imdbID);
      setPlayingMovieId(null);
    } else {
      setTrailerModalMovie(movie);
    }
  };

  const fetchRecentMovies = useCallback(
    async (mode: "popular" | "latest" = "popular", englishMode: boolean = true) => {
      setIsLoading(true);
      setSearchError(null);
      try {
        const res = await axios.get(`/api/movies/recent?sort=${mode}&lang=${englishMode ? "en" : "all"}`);
        if (res.data?.data?.movies && res.data.data.movies.length > 0) {
          const recentMovies: Movie[] = res.data.data.movies.map((m: any, idx: number) => ({
            imdbID:
              m.imdb_code ||
              `movie-${String(m.title || idx)
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "")}`,
            Title: m.title,
            Year: m.year ? m.year.toString() : "N/A",
            Poster: m.medium_cover_image || "N/A",
            Type: "movie",
            ytTrailerCode: m.yt_trailer_code || undefined,
            Language: m.language === "en" ? "English" : m.language ? String(m.language).toUpperCase() : "English",
          }));
          setMovies(recentMovies);
        } else {
          throw new Error("No movies found in response");
        }
      } catch (err) {
        console.error("Failed to fetch movies from accel.li, falling back to OMDB:", err);
        try {
          const fallbackRes = await axios.get("https://www.omdbapi.com/?s=Avengers&type=movie&apikey=thewdb");
          if (fallbackRes.data.Response === "True") {
            setMovies(fallbackRes.data.Search);
          } else {
            setMovies([]);
          }
        } catch {
          setMovies([]);
        }
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  // Load deep-linked movie if user opened a copied link (#movies?id=...&title=...)
  const loadFromMovieHash = useCallback(async () => {
    const hash = window.location.hash || "";
    if (!hash.startsWith("#movies?")) return false;
    const queryStr = hash.slice("#movies?".length);
    const params = new URLSearchParams(queryStr);
    const id = params.get("id")?.trim() || "";
    const title = params.get("title")?.trim() || "";
    if (!id && !title) return false;

    setIsLoading(true);
    setSearchError(null);
    try {
      let found: Movie | null = null;
      if (/^tt\d+$/i.test(id)) {
        const res = await axios.get(`https://www.omdbapi.com/?i=${encodeURIComponent(id)}&apikey=thewdb`, {
          timeout: 8000,
        });
        if (res.data?.Response === "True") {
          found = res.data;
        }
      }
      if (!found && title) {
        const res = await axios.get(`https://www.omdbapi.com/?t=${encodeURIComponent(title)}&apikey=thewdb`, {
          timeout: 8000,
        });
        if (res.data?.Response === "True") {
          found = res.data;
        }
      }
      if (!found && id) {
        found = {
          imdbID: id,
          Title: title || `Movie (${id})`,
          Year: "N/A",
          Poster: "N/A",
          Type: "movie",
        };
      }
      if (found) {
        setSearchQuery(found.Title);
        setMovies([found]);
        setPlayingMovieId(found.imdbID);
        return true;
      }
    } catch (err) {
      console.warn("Could not load shared movie link:", err);
    } finally {
      setIsLoading(false);
    }
    return false;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const loadedShared = await loadFromMovieHash();
      if (!loadedShared && active) {
        fetchRecentMovies("popular", true);
      }
    })();

    const onHashChange = () => {
      if (window.location.hash.startsWith("#movies?")) {
        loadFromMovieHash();
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      active = false;
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [fetchRecentMovies, loadFromMovieHash]);

  const prioritizeEnglishMovies = async (candidates: Movie[], englishMode: boolean): Promise<Movie[]> => {
    if (!englishMode || candidates.length === 0) return candidates;
    const head = candidates.slice(0, 8);
    const enrichedHead = await Promise.all(
      head.map(async (m) => {
        if (m.Language) return m;
        try {
          const detail = await axios.get(`https://www.omdbapi.com/?i=${encodeURIComponent(m.imdbID)}&apikey=thewdb`, {
            timeout: 3500,
          });
          if (detail.data?.Response === "True" && detail.data?.Language) {
            return { ...m, Language: String(detail.data.Language) };
          }
        } catch {
          // keep original if detail lookup times out
        }
        return m;
      })
    );
    const merged = [...enrichedHead, ...candidates.slice(8)];
    const englishMatched = merged.filter((m) => !m.Language || /\benglish\b/i.test(m.Language));
    return englishMatched.length > 0 ? englishMatched : merged;
  };

  const searchMovies = async (e?: React.FormEvent, englishModeOverride?: boolean) => {
    if (e) e.preventDefault();
    const useEnglish = englishModeOverride !== undefined ? englishModeOverride : englishOnly;
    if (!searchQuery.trim()) {
      fetchRecentMovies(sortMode, useEnglish);
      return;
    }

    setIsLoading(true);
    setSearchError(null);
    setPlayingMovieId(null);
    try {
      let results: Movie[] = [];
      const query = searchQuery.trim();

      // 1. If it's an IMDB ID
      if (/^tt\d+$/i.test(query)) {
        const idRes = await axios.get(`https://www.omdbapi.com/?i=${query}&apikey=thewdb`);
        if (idRes.data.Response === "True") {
          results.push(idRes.data);
        }
      } else {
        let titleQuery = query;
        let yearQuery = "";
        const yearMatch = query.match(/^(.*?)\s+(\d{4})$/);
        if (yearMatch) {
          titleQuery = yearMatch[1];
          yearQuery = `&y=${yearMatch[2]}`;
        }

        const [searchRes, exactRes] = await Promise.allSettled([
          axios.get(`https://www.omdbapi.com/?s=${encodeURIComponent(titleQuery)}${yearQuery}&apikey=thewdb`),
          axios.get(`https://www.omdbapi.com/?t=${encodeURIComponent(titleQuery)}${yearQuery}&apikey=thewdb`),
        ]);

        if (exactRes.status === "fulfilled" && exactRes.value.data.Response === "True") {
          results.push(exactRes.value.data);
        }

        if (searchRes.status === "fulfilled" && searchRes.value.data.Response === "True") {
          results = [...results, ...searchRes.value.data.Search];

          if (parseInt(searchRes.value.data.totalResults, 10) > 10) {
            try {
              const res2 = await axios.get(
                `https://www.omdbapi.com/?s=${encodeURIComponent(titleQuery)}${yearQuery}&page=2&apikey=thewdb`
              );
              if (res2.data.Response === "True") {
                results = [...results, ...res2.data.Search];
              }
            } catch (err) {
              console.error("Error fetching page 2:", err);
            }
          }
        }
      }

      if (results.length > 0) {
        const uniqueMovies = Array.from(new Map(results.map((m: Movie) => [m.imdbID, m])).values()) as Movie[];
        const ordered = await prioritizeEnglishMovies(uniqueMovies, useEnglish);
        setMovies(ordered);
      } else {
        try {
          const aiRes = await axios.post("/api/recommend-movies", {
            query,
            language: useEnglish ? "English" : "Any",
          });
          if (aiRes.data?.titles && Array.isArray(aiRes.data.titles)) {
            const titles: string[] = aiRes.data.titles;
            const moviePromises = titles.map((t) =>
              axios.get(`https://www.omdbapi.com/?t=${encodeURIComponent(t)}&apikey=thewdb`)
            );
            const omdbResponses = await Promise.allSettled(moviePromises);

            const aiResults: Movie[] = [];
            for (const res of omdbResponses) {
              if (res.status === "fulfilled" && res.value.data.Response === "True") {
                aiResults.push(res.value.data);
              }
            }

            if (aiResults.length > 0) {
              const uniqueMovies = Array.from(new Map(aiResults.map((m: Movie) => [m.imdbID, m])).values()) as Movie[];
              const ordered = await prioritizeEnglishMovies(uniqueMovies, useEnglish);
              setMovies(ordered);
              setIsLoading(false);
              return;
            }
          }
        } catch (err: any) {
          console.error("AI recommendation failed", err);
          if (err.response?.status === 503) {
            setMovies([]);
            setSearchError(
              "The AI recommendation service is currently busy due to high demand. Please search for a specific movie title instead."
            );
            setIsLoading(false);
            return;
          }
        }

        setMovies([]);
        setSearchError(
          "No results found. For obscure titles, try typing 'Title Year' (e.g. 'Pirates 2005') or an IMDb ID (e.g. 'tt0477457')."
        );
      }
    } catch (error) {
      console.error("Error fetching movies:", error);
      setMovies([]);
      setSearchError("An error occurred while searching.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyAllLinksForModal = (movie: Movie) => {
    const shareUrl = buildShareableMovieLink(movie);
    const serverLines = SERVERS.map((s) => `${s.name}: ${s.url(movie.Type, movie.imdbID)}`);
    const trailerUrl = trailerInfoMap[movie.imdbID]?.watchUrl || buildTrailerFallbackLink(movie);
    const lines = [
      `${movie.Title} (${movie.Year}) — Movie Links`,
      `Watch Page: ${shareUrl}`,
      ...serverLines,
      ...(modalArchiveLink ? [`Direct Video Stream: ${modalArchiveLink}`] : []),
      `Official Trailer: ${trailerUrl}`,
      ...(movie.imdbID.startsWith("tt") ? [`IMDb: ${buildImdbLink(movie.imdbID)}`] : []),
    ];
    handleCopyLink(lines.join("\n"), `all-${movie.imdbID}`);
  };

  return (
    <div className="p-4 max-w-7xl mx-auto space-y-6 pb-24">
      {/* Official Movie Trailer Modal */}
      {trailerModalMovie && (
        <div className="fixed inset-0 z-[9999] bg-black/90 flex flex-col items-center justify-center p-4 backdrop-blur-md animate-in fade-in duration-200">
          <div className="max-w-4xl w-full bg-[#141414] rounded-2xl border border-white/10 flex flex-col relative shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between p-4 sm:p-5 border-b border-white/10 bg-[#1a1a1a]">
              <div className="flex items-center gap-3">
                <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse"></span>
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-white leading-tight">
                    {trailerModalMovie.Title} ({trailerModalMovie.Year})
                  </h3>
                  <p className="text-xs text-gray-400">Official HD Movie Trailer</p>
                </div>
              </div>
              <button
                onClick={() => setTrailerModalMovie(null)}
                className="p-2 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                title="Close Trailer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Video Player */}
            <div className="relative w-full aspect-video bg-black">
              {loadingTrailers[trailerModalMovie.imdbID] ? (
                <div className="w-full h-full flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-white animate-spin" />
                </div>
              ) : trailerInfoMap[trailerModalMovie.imdbID]?.embedUrl ? (
                <iframe
                  src={trailerInfoMap[trailerModalMovie.imdbID].embedUrl!}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen={true}
                  title={`${trailerModalMovie.Title} Official Trailer`}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-4">
                  <Video className="w-12 h-12 text-red-500" />
                  <p className="text-sm text-gray-300 max-w-md">
                    Embedded trailer preview is unavailable for this title. Watch the official trailer directly on YouTube.
                  </p>
                  <a
                    href={trailerInfoMap[trailerModalMovie.imdbID]?.watchUrl || buildTrailerFallbackLink(trailerModalMovie)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-5 py-2.5 bg-red-600 hover:bg-red-500 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Play Trailer on YouTube</span>
                  </a>
                </div>
              )}
            </div>

            {/* Footer Controls */}
            <div className="p-4 sm:p-5 bg-[#1a1a1a] border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <a
                  href={trailerInfoMap[trailerModalMovie.imdbID]?.watchUrl || buildTrailerFallbackLink(trailerModalMovie)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 text-red-400 hover:text-red-300 font-semibold text-xs transition-all flex items-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Watch on YouTube</span>
                </a>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    const m = trailerModalMovie;
                    setTrailerModalMovie(null);
                    handleOpenLinksModal(m);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 hover:text-emerald-200 font-bold text-xs transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Link2 className="w-4 h-4" />
                  <span>Movie Links</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const m = trailerModalMovie;
                    setTrailerModalMovie(null);
                    setPlayingTrailerMovieId(null);
                    if (playingMovieId !== m.imdbID) {
                      handlePlayMovie(m);
                    }
                    const el = document.getElementById(`movie-article-${m.imdbID}`);
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition-colors flex items-center gap-2 shadow-lg shadow-blue-900/40 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Watch Full Movie Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTrailerModalMovie(null)}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 font-medium text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Copyable Movie Links Modal */}
      {linksModalMovie && (
        <div className="fixed inset-0 z-[9999] bg-black/85 flex flex-col items-center justify-center p-4 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
          <div className="max-w-2xl w-full bg-[#141414] rounded-2xl border border-white/10 flex flex-col relative shadow-2xl overflow-hidden my-auto max-h-[92vh]">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 sm:p-5 border-b border-white/10 bg-[#1a1a1a]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400 flex-shrink-0">
                  <Link2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
                    Copy & Share Movie Links
                  </div>
                  <h3 className="text-lg sm:text-xl font-bold text-white leading-tight">
                    {linksModalMovie.Title} ({linksModalMovie.Year})
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLinksModalMovie(null)}
                className="p-2 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
              {/* Primary Shareable Movie Link */}
              {(() => {
                const shareUrl = buildShareableMovieLink(linksModalMovie);
                const isCopied = copiedKey === `share-${linksModalMovie.imdbID}`;
                return (
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-950/60 to-indigo-950/40 border border-blue-500/40 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-blue-300 flex items-center gap-1.5">
                        <Share2 className="w-3.5 h-3.5" />
                        Direct Movie Link
                      </span>
                      <span className="text-[11px] text-gray-300">Opens this movie directly in your browser</span>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={shareUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        className="flex-1 bg-black/50 border border-white/15 rounded-xl px-3 py-2.5 text-xs text-blue-100 font-mono focus:outline-none focus:border-blue-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopyLink(shareUrl, `share-${linksModalMovie.imdbID}`)}
                        className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer flex-shrink-0 ${
                          isCopied
                            ? "bg-emerald-600 text-white"
                            : "bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-900/40"
                        }`}
                      >
                        {isCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        <span>{isCopied ? "Link Copied!" : "Copy Movie Link"}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Streaming Server Links */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-blue-400" />
                    <span>Streaming Player Links</span>
                  </h4>
                  <span className="text-[11px] text-gray-500">Tap any server link to copy or open</span>
                </div>

                <div className="space-y-2">
                  {SERVERS.map((server) => {
                    const serverUrl = server.url(linksModalMovie.Type, linksModalMovie.imdbID);
                    const key = `srv-${linksModalMovie.imdbID}-${server.id}`;
                    const isCopied = copiedKey === key;
                    return (
                      <div
                        key={server.id}
                        className="p-3 bg-[#1c1c1c] rounded-xl border border-white/10 hover:border-white/20 transition-colors space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">{server.name}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyLink(serverUrl, key)}
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                                isCopied
                                  ? "bg-emerald-600 text-white"
                                  : "bg-blue-600/20 hover:bg-blue-600 text-blue-200 hover:text-white border border-blue-500/35"
                              }`}
                            >
                              {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{isCopied ? "Copied!" : "Copy Link"}</span>
                            </button>
                            <a
                              href={serverUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                        <input
                          type="text"
                          readOnly
                          value={serverUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="w-full bg-black/40 border border-white/5 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-400 font-mono focus:outline-none focus:border-blue-500/50"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Direct Video Stream Link (Archive.org) & Reference Links */}
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Direct Stream & Reference Links</span>
                </h4>

                {loadingModalLinks ? (
                  <div className="p-3 rounded-xl bg-[#1c1c1c] border border-white/5 flex items-center gap-2 text-xs text-gray-400">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                    <span>Checking for public direct video stream link...</span>
                  </div>
                ) : modalArchiveLink ? (
                  <div className="p-3 bg-emerald-950/25 rounded-xl border border-emerald-500/35 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-emerald-300">Direct Public Video Stream Link</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(modalArchiveLink, `direct-${linksModalMovie.imdbID}`)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            copiedKey === `direct-${linksModalMovie.imdbID}`
                              ? "bg-emerald-600 text-white"
                              : "bg-emerald-600/25 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40"
                          }`}
                        >
                          {copiedKey === `direct-${linksModalMovie.imdbID}` ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedKey === `direct-${linksModalMovie.imdbID}` ? "Copied!" : "Copy Link"}</span>
                        </button>
                        <a
                          href={modalArchiveLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                    <input
                      type="text"
                      readOnly
                      value={modalArchiveLink}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full bg-black/40 border border-white/5 rounded-lg px-2.5 py-1.5 text-[11px] text-emerald-200/80 font-mono focus:outline-none focus:border-emerald-500/50"
                    />
                  </div>
                ) : null}

                {/* Trailer Link */}
                {(() => {
                  const trailerUrl =
                    trailerInfoMap[linksModalMovie.imdbID]?.watchUrl || buildTrailerFallbackLink(linksModalMovie);
                  const key = `trailer-${linksModalMovie.imdbID}`;
                  const isCopied = copiedKey === key;
                  return (
                    <div className="p-3 bg-[#1c1c1c] rounded-xl border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white">Official Trailer Link (YouTube)</div>
                        <div className="text-[11px] text-gray-400 truncate font-mono mt-0.5">{trailerUrl}</div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(trailerUrl, key)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            isCopied ? "bg-emerald-600 text-white" : "bg-white/10 hover:bg-white/20 text-gray-200"
                          }`}
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{isCopied ? "Copied!" : "Copy Link"}</span>
                        </button>
                        <a
                          href={trailerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white text-[11px] font-semibold flex items-center gap-1"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })()}

                {/* IMDb Page Link */}
                {linksModalMovie.imdbID.startsWith("tt") && (() => {
                  const imdbUrl = buildImdbLink(linksModalMovie.imdbID);
                  const key = `imdb-${linksModalMovie.imdbID}`;
                  const isCopied = copiedKey === key;
                  return (
                    <div className="p-3 bg-[#1c1c1c] rounded-xl border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white">IMDb Movie Link</div>
                        <div className="text-[11px] text-gray-400 truncate font-mono mt-0.5">{imdbUrl}</div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(imdbUrl, key)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            isCopied ? "bg-emerald-600 text-white" : "bg-white/10 hover:bg-white/20 text-gray-200"
                          }`}
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{isCopied ? "Copied!" : "Copy Link"}</span>
                        </button>
                        <a
                          href={imdbUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white text-[11px] font-semibold flex items-center gap-1"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-[#1a1a1a] border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleCopyAllLinksForModal(linksModalMovie)}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  copiedKey === `all-${linksModalMovie.imdbID}`
                    ? "bg-emerald-600 text-white"
                    : "bg-blue-600/20 hover:bg-blue-600 text-blue-200 hover:text-white border border-blue-500/35"
                }`}
              >
                {copiedKey === `all-${linksModalMovie.imdbID}` ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === `all-${linksModalMovie.imdbID}` ? "All Links Copied!" : "Copy All Links"}</span>
              </button>
              <button
                type="button"
                onClick={() => setLinksModalMovie(null)}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mb-6 lg:hidden flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img
            src="/logo-sm.png"
            alt="GNS Logo"
            width={40}
            height={40}
            decoding="async"
            className="h-10 w-10 object-contain rounded-lg cursor-pointer"
            title="Global News Site"
          />
          <h1 className="text-lg font-bold text-white m-0 tracking-tight">Global News Site</h1>
        </div>
      </div>

      <form onSubmit={searchMovies} className="mb-4">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <input
              type="text"
              placeholder="Search for movies or shows..."
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                if (!val.trim()) {
                  fetchRecentMovies(sortMode, englishOnly);
                }
              }}
              className="w-full bg-[#1a1a1a] border border-white/10 rounded-full py-3 pl-12 pr-4 text-white focus:outline-none focus:border-white/30 transition-colors"
            />
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          </div>
          <button
            type="submit"
            disabled={isLoading || !searchQuery.trim()}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 rounded-full transition-colors disabled:opacity-50 text-white font-medium flex-shrink-0 cursor-pointer"
          >
            Search
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        {!searchQuery ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSortMode("popular");
                fetchRecentMovies("popular", englishOnly);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                sortMode === "popular"
                  ? "bg-blue-600 text-white"
                  : "bg-white/5 text-gray-400 hover:text-white hover:bg-white/10"
              }`}
            >
              Popular Movies
            </button>
            <button
              type="button"
              onClick={() => {
                setSortMode("latest");
                fetchRecentMovies("latest", englishOnly);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                sortMode === "latest"
                  ? "bg-blue-600 text-white"
                  : "bg-white/5 text-gray-400 hover:text-white hover:bg-white/10"
              }`}
            >
              Latest Additions
            </button>
          </div>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={() => {
            const next = !englishOnly;
            setEnglishOnly(next);
            if (!searchQuery.trim()) {
              fetchRecentMovies(sortMode, next);
            } else {
              searchMovies(undefined, next);
            }
          }}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition-colors border cursor-pointer ${
            englishOnly
              ? "bg-green-600/20 border-green-500/40 text-green-300"
              : "bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10"
          }`}
          title="Filter movies to English spoken audio"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{englishOnly ? "English Spoken: ON" : "All Languages"}</span>
        </button>
      </div>

      {isLoading && (
        <div className="flex flex-col items-center justify-center py-20 space-y-4">
          <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
          <p className="text-sm font-medium text-gray-400">Searching...</p>
        </div>
      )}

      {!isLoading && movies.length === 0 && searchQuery && (
        <div className="text-center py-20 text-gray-400">
          {searchError ? <span className="text-red-400">{searchError}</span> : `No results found for "${searchQuery}".`}
        </div>
      )}

      {!isLoading && (
        <div className="space-y-6">
          {movies.map((movie) => {
            const activeServerUrl =
              useDirectMp4[movie.imdbID] && directUrls[movie.imdbID]
                ? directUrls[movie.imdbID]
                : SERVERS.find((s) => s.id === playerServerId)?.url(movie.Type, movie.imdbID) ||
                  SERVERS[0].url(movie.Type, movie.imdbID);
            const shareableUrl = buildShareableMovieLink(movie);
            const cardCopyKey = `card-share-${movie.imdbID}`;
            const streamCopyKey = `player-stream-${movie.imdbID}`;

            return (
              <article
                key={movie.imdbID}
                id={`movie-article-${movie.imdbID}`}
                className="bg-[#1a1a1a] rounded-3xl overflow-hidden border border-white/5 transition-all hover:border-white/10"
              >
                <div className="relative w-full flex flex-col group overflow-hidden bg-black rounded-t-3xl">
                  <div className="relative w-full aspect-video flex items-center justify-center">
                    {playingMovieId === movie.imdbID ? (
                      useDirectMp4[movie.imdbID] && directUrls[movie.imdbID] ? (
                        <NativeVideoPlayer
                          src={directUrls[movie.imdbID]}
                          poster={movie.Poster !== "N/A" ? movie.Poster : undefined}
                        />
                      ) : (
                        <CleanVideoPlayer
                          id={`video-iframe-${movie.imdbID}`}
                          src={
                            SERVERS.find((s) => s.id === playerServerId)?.url(movie.Type, movie.imdbID) ||
                            SERVERS[0].url(movie.Type, movie.imdbID)
                          }
                          serverName={SERVERS.find((s) => s.id === playerServerId)?.name}
                          onNextServer={handleSwitchToNextServer}
                        />
                      )
                    ) : playingTrailerMovieId === movie.imdbID ? (
                      loadingTrailers[movie.imdbID] ? (
                        <div className="w-full h-full flex items-center justify-center">
                          <Loader2 className="w-8 h-8 text-white animate-spin" />
                        </div>
                      ) : trailerInfoMap[movie.imdbID]?.embedUrl ? (
                        <iframe
                          src={trailerInfoMap[movie.imdbID].embedUrl!}
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                          referrerPolicy="strict-origin-when-cross-origin"
                          allowFullScreen={true}
                          title={`${movie.Title} Official Trailer`}
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3 bg-black">
                          <Video className="w-10 h-10 text-red-500" />
                          <p className="text-xs text-gray-300">Inline embed unavailable for this title.</p>
                          <a
                            href={trailerInfoMap[movie.imdbID]?.watchUrl || buildTrailerFallbackLink(movie)}
                            target="_blank"
                            rel="noreferrer"
                            className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white font-bold text-xs rounded-xl flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Watch Trailer on YouTube</span>
                          </a>
                        </div>
                      )
                    ) : (
                      <>
                        <img
                          src={`/api/proxy-image?url=${encodeURIComponent(
                            movie.Poster !== "N/A"
                              ? movie.Poster
                              : "https://images.unsplash.com/photo-1536440136628-849c177e76a1?auto=format&fit=crop&q=80&w=800"
                          )}`}
                          alt={movie.Title}
                          className="w-full h-full object-cover opacity-60 group-hover:scale-105 transition-transform duration-500"
                          crossOrigin="anonymous"
                        />
                        <button
                          type="button"
                          onClick={() => handlePlayMovie(movie)}
                          className="absolute inset-0 flex items-center justify-center no-capture cursor-pointer"
                        >
                          <div className="w-16 h-16 bg-blue-600/90 backdrop-blur-md rounded-full flex items-center justify-center hover:scale-110 transition-transform shadow-lg shadow-blue-900/50">
                            <Play className="w-8 h-8 text-white fill-white ml-1" />
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayTrailer(movie, false);
                          }}
                          className="absolute bottom-4 right-4 px-3.5 py-1.5 rounded-full bg-black/80 hover:bg-red-600 border border-white/20 hover:border-red-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-all shadow-lg backdrop-blur-md cursor-pointer"
                          disabled={loadingTrailers[movie.imdbID]}
                        >
                          {loadingTrailers[movie.imdbID] ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Video className="w-3.5 h-3.5 text-red-400 group-hover:text-white" />
                          )}
                          <span>{loadingTrailers[movie.imdbID] ? "Loading..." : "Watch Trailer"}</span>
                        </button>
                      </>
                    )}
                  </div>
                  {playingMovieId === movie.imdbID && (
                    <div className="p-3 bg-[#111] border-b border-white/5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="text-xs text-gray-400 font-medium">Server:</span>
                          <div className="flex flex-wrap gap-2">
                            {SERVERS.map((server) => (
                              <button
                                key={server.id}
                                type="button"
                                onClick={() => {
                                  setUseDirectMp4((prev) => ({ ...prev, [movie.imdbID]: false }));
                                  setPlayerServerId(server.id);
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  !useDirectMp4[movie.imdbID] && playerServerId === server.id
                                    ? "bg-blue-600 text-white shadow-md shadow-blue-900/20"
                                    : "bg-white/5 text-gray-400 hover:bg-white/10 hover:text-gray-200"
                                }`}
                              >
                                {server.name}
                              </button>
                            ))}
                            {directUrls[movie.imdbID] && (
                              <button
                                type="button"
                                onClick={() =>
                                  setUseDirectMp4((prev) => ({ ...prev, [movie.imdbID]: !prev[movie.imdbID] }))
                                }
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  useDirectMp4[movie.imdbID]
                                    ? "bg-green-600 text-white shadow-md shadow-green-900/20"
                                    : "bg-green-600/20 text-green-300 hover:bg-green-600/30 border border-green-500/30"
                                }`}
                              >
                                Direct Stream
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const iframe = document.getElementById(`video-iframe-${movie.imdbID}`);
                            if (iframe) {
                              if (iframe.requestFullscreen) iframe.requestFullscreen();
                              else if ((iframe as any).webkitRequestFullscreen)
                                (iframe as any).webkitRequestFullscreen();
                              else if ((iframe as any).msRequestFullscreen) (iframe as any).msRequestFullscreen();
                            }
                          }}
                          className="px-4 py-2 bg-gray-800 hover:bg-gray-700 shadow-lg border border-white/10 text-white text-xs font-bold rounded-lg flex items-center gap-2 transition-all cursor-pointer"
                          title="Enter Full HD Screen Mode"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path>
                          </svg>
                          Full HD Screen
                        </button>
                        <a
                          href={activeServerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-900/20 text-white text-xs font-bold rounded-lg flex items-center gap-2 transition-all"
                          title="Open player in new tab if it doesn't load"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open in New Tab</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(activeServerUrl, streamCopyKey)}
                          className={`px-4 py-2 shadow-lg text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                            copiedKey === streamCopyKey
                              ? "bg-emerald-600"
                              : "bg-emerald-600/80 hover:bg-emerald-600"
                          }`}
                          title="Copy current movie stream link"
                        >
                          {copiedKey === streamCopyKey ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedKey === streamCopyKey ? "Link Copied!" : "Copy Stream Link"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenLinksModal(movie)}
                          className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer"
                          title="View and copy all links for this movie"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>All Links</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="p-6">
                  <div className="flex items-center gap-3 text-xs font-medium text-gray-400 mb-3 tracking-wide flex-wrap">
                    <span className="flex items-center gap-1.5 text-blue-400 uppercase tracking-wider">
                      <Film className="w-3.5 h-3.5" />
                      {movie.Type}
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" />
                      {movie.Year}
                    </span>
                    {movie.Language && (
                      <>
                        <span>•</span>
                        <span className="flex items-center gap-1 text-green-400 font-semibold">
                          <Globe className="w-3 h-3" />
                          {movie.Language.split(",")[0].trim()} Audio
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <h2 className="text-2xl font-bold mb-1 leading-snug text-white">{movie.Title}</h2>
                  </div>

                  {/* Visible Copyable Movie Links on Every Movie Card */}
                  <div className="mt-3 p-3 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1 sm:w-24 flex-shrink-0">
                        <Link2 className="w-3.5 h-3.5" />
                        Movie Link
                      </span>
                      <input
                        type="text"
                        readOnly
                        value={shareableUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label={`Shareable link for ${movie.Title}`}
                        className="flex-1 min-w-0 bg-[#121212] border border-white/10 rounded-xl px-3 py-1.5 text-xs text-gray-200 font-mono focus:outline-none focus:border-emerald-500/60"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopyLink(shareableUrl, cardCopyKey)}
                        className={`px-3.5 py-1.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer flex-shrink-0 ${
                          copiedKey === cardCopyKey
                            ? "bg-emerald-600 text-white"
                            : "bg-emerald-600/25 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white"
                        }`}
                      >
                        {copiedKey === cardCopyKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === cardCopyKey ? "Copied!" : "Copy"}</span>
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-400 flex items-center gap-1 sm:w-24 flex-shrink-0">
                        <Globe className="w-3.5 h-3.5" />
                        Stream Link
                      </span>
                      <input
                        type="text"
                        readOnly
                        value={activeServerUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label={`Direct stream link for ${movie.Title}`}
                        className="flex-1 min-w-0 bg-[#121212] border border-white/10 rounded-xl px-3 py-1.5 text-xs text-gray-300 font-mono focus:outline-none focus:border-blue-500/60"
                      />
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(activeServerUrl, `card-stream-${movie.imdbID}`)}
                          className={`px-3.5 py-1.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                            copiedKey === `card-stream-${movie.imdbID}`
                              ? "bg-emerald-600 text-white"
                              : "bg-blue-600/25 hover:bg-blue-600 border border-blue-500/40 text-blue-200 hover:text-white"
                          }`}
                        >
                          {copiedKey === `card-stream-${movie.imdbID}` ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedKey === `card-stream-${movie.imdbID}` ? "Copied!" : "Copy"}</span>
                        </button>
                        <a
                          href={activeServerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300 hover:text-white text-xs font-semibold flex items-center gap-1 transition-colors"
                          title="Open stream link in new tab"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 mt-4 pt-4 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => handlePlayMovie(movie)}
                      className={`px-4 py-2 rounded-xl font-semibold text-xs transition-all flex items-center gap-2 cursor-pointer ${
                        playingMovieId === movie.imdbID
                          ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30 ring-2 ring-blue-400"
                          : "bg-white/5 hover:bg-blue-600 text-gray-200 hover:text-white border border-white/10 hover:border-blue-500"
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{playingMovieId === movie.imdbID ? "Playing Movie..." : "Watch Full Movie"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        handlePlayTrailer(movie, false);
                      }}
                      className="px-4 py-2 rounded-xl bg-red-600/10 hover:bg-red-600/20 border border-red-500/30 text-red-400 hover:text-red-300 font-semibold text-xs transition-all flex items-center gap-2 cursor-pointer"
                      disabled={loadingTrailers[movie.imdbID]}
                    >
                      {loadingTrailers[movie.imdbID] ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Video className="w-3.5 h-3.5" />
                      )}
                      <span>{loadingTrailers[movie.imdbID] ? "Loading..." : "Official Trailer"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (playingTrailerMovieId === movie.imdbID) {
                          setPlayingTrailerMovieId(null);
                        } else {
                          handlePlayTrailer(movie, true);
                        }
                      }}
                      className={`px-3.5 py-2 rounded-xl font-semibold text-xs transition-all flex items-center gap-1.5 cursor-pointer ${
                        playingTrailerMovieId === movie.imdbID
                          ? "bg-red-600 text-white shadow-lg ring-2 ring-red-400"
                          : "bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10"
                      }`}
                      title="Play Trailer inline in player"
                      disabled={loadingTrailers[movie.imdbID]}
                    >
                      {loadingTrailers[movie.imdbID] ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <span>{playingTrailerMovieId === movie.imdbID ? "Close Trailer" : "Inline Trailer"}</span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyLink(shareableUrl, cardCopyKey)}
                      className={`px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shadow-sm ${
                        copiedKey === cardCopyKey
                          ? "bg-emerald-600 text-white border border-emerald-400"
                          : "bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white"
                      }`}
                      title="Copy direct watch link for this movie"
                    >
                      {copiedKey === cardCopyKey ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === cardCopyKey ? "Link Copied!" : "Copy Movie Link"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenLinksModal(movie)}
                      className="px-4 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600 border border-blue-500/40 text-blue-200 hover:text-white font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                      title="View and copy all server and stream links for this movie"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Movie Links</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
