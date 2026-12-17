import React, { useState, useEffect, useCallback } from 'react';
import {
  Loader2,
  Play,
  Film,
  Database,
  ShieldCheck,
  ExternalLink,
  Copy,
  Check,
  Link2,
} from 'lucide-react';
import { collection, getDocs, setDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import NativeVideoPlayer from './NativeVideoPlayer';
import { isAdminUser } from '../utils/subscription';
import { User } from 'firebase/auth';
import { copyTextToClipboard } from '../utils/clipboard';

interface AdFreeMovie {
  id: string;
  title: string;
  poster_url: string;
  video_url: string;
  description?: string;
}

interface AdFreeMoviesProps {
  user?: User | null;
}

const VERIFIED_ARCHIVE_VIDEO_URLS: Record<string, string> = {
  night_of_the_living_dead: "https://archive.org/download/night_of_the_living_dead_dvd/Night.mp4",
  house_on_haunted_hill: "https://archive.org/download/house_on_haunted_hill_ipod/house_on_haunted_hill.mp4",
  plan_9_from_outer_space: "https://archive.org/download/774-plan-9-from-outer-space/774-Plan9FromOuterSpace.mp4",
};

const INITIAL_MOCK_DATA: AdFreeMovie[] = [
  {
    id: "night_of_the_living_dead",
    title: "Night of the Living Dead",
    poster_url: "https://archive.org/download/night_of_the_living_dead_dvd/night_of_the_living_dead_dvd.thumbs/Night_000300.jpg",
    video_url: VERIFIED_ARCHIVE_VIDEO_URLS.night_of_the_living_dead,
    description: "The dead come back to life and eat the living in this low budget, black and white film..."
  },
  {
    id: "house_on_haunted_hill",
    title: "House on Haunted Hill",
    poster_url: "https://archive.org/download/house_on_haunted_hill_ipod/house_on_haunted_hill_ipod.thumbs/house_on_haunted_hill_000300.jpg",
    video_url: VERIFIED_ARCHIVE_VIDEO_URLS.house_on_haunted_hill,
    description: "A millionaire offers $10,000 to five people who agree to be locked in a large, spooky, rented house overnight."
  },
  {
    id: "plan_9_from_outer_space",
    title: "Plan 9 from Outer Space",
    poster_url: "https://archive.org/download/774-plan-9-from-outer-space/774-plan-9-from-outer-space.thumbs/774-Plan9FromOuterSpace_000300.jpg",
    video_url: VERIFIED_ARCHIVE_VIDEO_URLS.plan_9_from_outer_space,
    description: "Evil aliens attack Earth and set their terrible Plan 9 into action. As the aliens resurrect the dead of the Earth, the lives of the living are in danger."
  }
];

function buildShareableArchiveLink(movieId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://globalnews.site';
  return `${origin}/#adfree?movie=${encodeURIComponent(movieId)}`;
}

export default function AdFreeMovies({ user }: AdFreeMoviesProps) {
  const [movies, setMovies] = useState<AdFreeMovie[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [playingMovie, setPlayingMovie] = useState<AdFreeMovie | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const isAdmin = isAdminUser(user);

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2500);
    }
  };

  const selectDeepLinkedMovie = useCallback((list: AdFreeMovie[]) => {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#adfree?')) return;
    const params = new URLSearchParams(hash.slice('#adfree?'.length));
    const movieId = params.get('movie');
    if (!movieId) return;
    const matched = list.find((m) => m.id === movieId);
    if (matched) {
      setPlayingMovie(matched);
    }
  }, []);

  useEffect(() => {
    const fetchMovies = async () => {
      setIsLoading(true);
      try {
        const moviesCol = collection(db, 'movies');
        const movieSnapshot = await getDocs(moviesCol);

        let loadedList: AdFreeMovie[] = [];
        if (movieSnapshot.empty) {
          for (const movie of INITIAL_MOCK_DATA) {
            await setDoc(doc(db, 'movies', movie.id), movie).catch(() => {});
          }
          loadedList = INITIAL_MOCK_DATA;
        } else {
          loadedList = movieSnapshot.docs.map((d) => {
            const item = d.data() as AdFreeMovie;
            if (VERIFIED_ARCHIVE_VIDEO_URLS[item.id] && item.video_url !== VERIFIED_ARCHIVE_VIDEO_URLS[item.id]) {
              const matchingMock = INITIAL_MOCK_DATA.find((m) => m.id === item.id);
              const upgraded = {
                ...item,
                video_url: VERIFIED_ARCHIVE_VIDEO_URLS[item.id],
                poster_url: matchingMock?.poster_url || item.poster_url,
              };
              setDoc(doc(db, 'movies', item.id), upgraded).catch(() => {});
              return upgraded;
            }
            return item;
          });
        }
        setMovies(loadedList);
        selectDeepLinkedMovie(loadedList);
      } catch (error) {
        console.error('Error fetching movies from Firestore:', error);
        setMovies(INITIAL_MOCK_DATA);
        selectDeepLinkedMovie(INITIAL_MOCK_DATA);
      } finally {
        setIsLoading(false);
      }
    };

    fetchMovies();
  }, [selectDeepLinkedMovie]);

  const handleMovieClick = (movie: AdFreeMovie) => {
    setPlayingMovie(movie);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="w-full pb-10">
      <div className="bg-[#111] border-b border-white/10 p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-3xl font-black text-white flex items-center gap-3 tracking-tight">
              <Database className="w-8 h-8 text-green-500" />
              Ad-Free Archive
            </h2>
            {isAdmin && (
              <span className="px-3 py-1 bg-purple-500/20 border border-purple-500/30 text-purple-300 rounded-full text-xs font-bold flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin
              </span>
            )}
          </div>
          <p className="text-gray-400 mt-2 text-sm max-w-2xl">
            Stream clean public-domain classics and copy direct movie links to share or open anywhere.
          </p>
        </div>
      </div>

      <div className="p-4 max-w-7xl mx-auto mt-4 space-y-6">
        {playingMovie && (
          <div className="mb-8 bg-black rounded-3xl overflow-hidden shadow-2xl border border-white/10 p-1">
            <div className="flex items-center justify-between p-4 pb-3 border-b border-white/10 gap-3 flex-wrap">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <Play className="w-5 h-5 text-green-500 fill-current" />
                Now Playing: {playingMovie.title}
              </h3>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleCopy(buildShareableArchiveLink(playingMovie.id), `playing-share-${playingMovie.id}`)}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold text-white transition-colors flex items-center gap-1.5 shadow cursor-pointer ${
                    copiedKey === `playing-share-${playingMovie.id}`
                      ? 'bg-emerald-600'
                      : 'bg-blue-600 hover:bg-blue-500'
                  }`}
                >
                  {copiedKey === `playing-share-${playingMovie.id}` ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedKey === `playing-share-${playingMovie.id}` ? 'Movie Link Copied!' : 'Copy Movie Link'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(playingMovie.video_url, `playing-video-${playingMovie.id}`)}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold text-white transition-colors flex items-center gap-1.5 cursor-pointer ${
                    copiedKey === `playing-video-${playingMovie.id}`
                      ? 'bg-emerald-600'
                      : 'bg-white/10 hover:bg-emerald-600'
                  }`}
                >
                  {copiedKey === `playing-video-${playingMovie.id}` ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedKey === `playing-video-${playingMovie.id}` ? 'Video Link Copied!' : 'Copy Video URL'}
                  </span>
                </button>
                <a
                  href={playingMovie.video_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 bg-white/10 hover:bg-white/20 rounded-full text-xs font-bold text-white transition-colors flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Link</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPlayingMovie(null)}
                  className="px-4 py-2 bg-white/10 hover:bg-white/20 rounded-full text-xs font-medium transition-colors cursor-pointer"
                >
                  Close Player
                </button>
              </div>
            </div>
            <div className="px-4 py-2.5 bg-[#121212] border-b border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 flex-shrink-0">
                Direct Link:
              </span>
              <input
                type="text"
                readOnly
                value={playingMovie.video_url}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-gray-300 font-mono focus:outline-none focus:border-blue-500/50"
              />
            </div>
            <div className="aspect-video w-full bg-black rounded-b-2xl overflow-hidden">
              <NativeVideoPlayer src={playingMovie.video_url} poster={playingMovie.poster_url} />
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-32 space-y-4">
            <Loader2 className="w-10 h-10 text-green-500 animate-spin" />
            <p className="text-gray-400 font-medium">Fetching clean sources from database...</p>
          </div>
        ) : (
          <div>
            <h3 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
              <Film className="w-5 h-5 text-gray-400" />
              Direct Database Streams
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {movies.map((movie) => {
                const shareUrl = buildShareableArchiveLink(movie.id);
                const shareCopied = copiedKey === `card-share-${movie.id}`;
                const videoCopied = copiedKey === `card-video-${movie.id}`;

                return (
                  <div
                    key={movie.id}
                    className="bg-[#1a1a1a] rounded-2xl overflow-hidden shadow-lg border border-white/5 hover:border-green-500/30 transition-all duration-300 group cursor-pointer flex flex-col"
                    onClick={() => handleMovieClick(movie)}
                  >
                    <div className="relative aspect-video overflow-hidden bg-black">
                      <img
                        src={movie.poster_url}
                        alt={movie.title}
                        className="w-full h-full object-cover opacity-80 group-hover:opacity-100 group-hover:scale-105 transition-all duration-500"
                      />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-14 h-14 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center border border-white/20 group-hover:scale-110 transition-transform">
                          <Play className="w-6 h-6 text-white fill-current ml-1" />
                        </div>
                      </div>
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div>
                        <h4 className="text-lg font-bold text-white group-hover:text-green-400 transition-colors line-clamp-1">
                          {movie.title}
                        </h4>
                        {movie.description && (
                          <p className="text-gray-400 text-sm mt-2 line-clamp-2">{movie.description}</p>
                        )}
                      </div>

                      <div className="space-y-2.5 pt-2 border-t border-white/5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5 bg-black/40 border border-white/10 rounded-xl p-1.5">
                          <input
                            type="text"
                            readOnly
                            value={movie.video_url}
                            onFocus={(e) => e.currentTarget.select()}
                            aria-label={`Movie link for ${movie.title}`}
                            className="flex-1 min-w-0 bg-transparent px-2 py-1 text-[11px] text-gray-300 font-mono focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleCopy(movie.video_url, `card-input-${movie.id}`)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 flex-shrink-0 transition-colors cursor-pointer ${
                              copiedKey === `card-input-${movie.id}`
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white/10 hover:bg-blue-600 text-gray-200 hover:text-white'
                            }`}
                          >
                            {copiedKey === `card-input-${movie.id}` ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedKey === `card-input-${movie.id}` ? 'Copied!' : 'Copy'}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopy(shareUrl, `card-share-${movie.id}`)}
                            className={`px-2.5 py-2.5 rounded-xl text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 shadow cursor-pointer ${
                              shareCopied
                                ? 'bg-emerald-600 text-white'
                                : 'bg-blue-600 hover:bg-blue-500 text-white'
                            }`}
                          >
                            {shareCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{shareCopied ? 'Copied!' : 'Copy Movie Link'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopy(movie.video_url, `card-video-${movie.id}`)}
                            className={`px-2.5 py-2.5 rounded-xl text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                              videoCopied
                                ? 'bg-emerald-600 text-white'
                                : 'bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/35 text-emerald-200 hover:text-white'
                            }`}
                          >
                            {videoCopied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                            <span>{videoCopied ? 'Copied!' : 'Copy Video Link'}</span>
                          </button>
                        </div>

                        <a
                          href={movie.video_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 hover:text-white rounded-xl text-[11px] font-semibold transition-all flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Direct Link</span>
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
