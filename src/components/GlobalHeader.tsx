import React from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import { isAdminUser } from '../utils/admin';

interface GlobalHeaderProps {
  onSearchClick: () => void;
  onNotificationClick: () => void;
  user?: User | null;
  onOpenAuth?: () => void;
}

/**
 * Automatically turns on Christmas decoration every December (Dec 1 – Dec 31).
 */
export function isChristmasSeason(date: Date = new Date()): boolean {
  return date.getMonth() === 11;
}

function ChristmasTreeIcon() {
  return (
    <svg
      width="24"
      height="26"
      viewBox="0 0 24 26"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="flex-shrink-0 drop-shadow-[0_0_6px_rgba(34,197,94,0.45)]"
      aria-hidden="true"
    >
      {/* Glowing Star */}
      <path
        d="M12 0.5L13.18 3.12L16 3.4L13.9 5.3L14.48 8.05L12 6.65L9.52 8.05L10.1 5.3L8 3.4L10.82 3.12L12 0.5Z"
        fill="#FACC15"
        className="animate-pulse"
      />
      {/* Tree tiers */}
      <path d="M12 5.5L6.5 12H17.5L12 5.5Z" fill="#16A34A" />
      <path d="M12 9.5L4.5 17H19.5L12 9.5Z" fill="#15803D" />
      <path d="M12 13.5L2.5 22H21.5L12 13.5Z" fill="#166534" />
      {/* Trunk */}
      <rect x="10" y="22" width="4" height="3.5" rx="0.8" fill="#92400E" />
      {/* Garland shimmer */}
      <path
        d="M7.5 11.2C10 12.2 14 12.2 16.5 11.2"
        stroke="#FDE047"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeOpacity="0.85"
      />
      <path
        d="M5.5 16C9.5 17.5 14.5 17.5 18.5 16"
        stroke="#FEF08A"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeOpacity="0.8"
      />
      {/* Ornaments */}
      <circle cx="10.2" cy="10.5" r="1.1" fill="#EF4444" className="animate-pulse" />
      <circle cx="14.2" cy="11.2" r="1" fill="#38BDF8" />
      <circle cx="8.2" cy="15.2" r="1.2" fill="#FACC15" />
      <circle cx="12.5" cy="14.6" r="1.05" fill="#F43F5E" className="animate-pulse" />
      <circle cx="16.2" cy="15.6" r="1.1" fill="#60A5FA" />
      <circle cx="6.2" cy="20.1" r="1.2" fill="#EF4444" />
      <circle cx="10.5" cy="19.6" r="1.15" fill="#FACC15" className="animate-pulse" />
      <circle cx="14.5" cy="20.2" r="1.2" fill="#38BDF8" />
      <circle cx="18.1" cy="20.5" r="1.05" fill="#F43F5E" />
    </svg>
  );
}

export default function GlobalHeader({
  onSearchClick,
  user,
  onOpenAuth,
}: GlobalHeaderProps) {
  const isAdmin = isAdminUser(user);
  const christmas = isChristmasSeason();

  return (
    <header className="sticky top-0 z-40 bg-[#0a0a0a]/90 backdrop-blur-xl border-b border-white/10">
      {christmas && (
        <div
          className="h-0.5 w-full bg-gradient-to-r from-red-600 via-yellow-400 via-emerald-500 to-red-600 opacity-85"
          aria-hidden="true"
        />
      )}
      <div className="max-w-7xl mx-auto px-4 pr-16 h-16 flex items-center justify-between gap-2">
        <div
          onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'news' }))}
          className="flex items-center gap-2.5 cursor-pointer min-w-0"
        >
          <img
            src="/logo-sm.png"
            alt="GlobalNews Logo"
            width={32}
            height={32}
            decoding="async"
            className="w-8 h-8 rounded-lg object-contain bg-white/5 flex-shrink-0"
          />
          <div className="flex items-center gap-1.5 min-w-0">
            {christmas && <ChristmasTreeIcon />}
            <h1
              className={`text-xl font-bold tracking-tight truncate ${
                christmas
                  ? 'bg-gradient-to-r from-white via-emerald-100 to-red-200 bg-clip-text text-transparent'
                  : 'text-white'
              }`}
            >
              GlobalNews
            </h1>
            {christmas && (
              <span
                className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-600/20 border border-emerald-500/35 text-[10px] font-bold text-emerald-300 uppercase tracking-wider flex-shrink-0"
                title="Merry Christmas from GlobalNews"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                Xmas
              </span>
            )}
          </div>
        </div>

        <nav className="hidden lg:flex items-center gap-6" aria-label="Main navigation">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'news' }))}
            className="text-sm font-medium text-gray-300 hover:text-white transition-colors"
          >
            News
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'explore' }))}
            className="text-sm font-medium text-gray-300 hover:text-white transition-colors"
          >
            Explore
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'search' }))}
            className="text-sm font-medium text-gray-300 hover:text-white transition-colors"
          >
            Search
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'movies' }))}
            className="text-sm font-medium text-gray-300 hover:text-white transition-colors"
          >
            Movies
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'automation' }))}
            className="text-sm font-semibold text-blue-400 hover:text-blue-300 transition-colors"
          >
            AI Videos
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'saved' }))}
            className="text-sm font-medium text-gray-300 hover:text-white transition-colors"
          >
            Saved
          </button>
        </nav>

        <div className="flex items-center gap-2.5 flex-shrink-0">
          {isAdmin && (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'admin' }))}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 text-xs font-bold rounded-full transition-colors cursor-pointer"
              title="Open Admin Dashboard"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin
            </button>
          )}

          {!user && (
            <button
              onClick={onOpenAuth}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl transition-all shadow-md shadow-blue-600/20 cursor-pointer"
            >
              Sign In
            </button>
          )}

          <button
            onClick={onSearchClick}
            className="p-2 text-gray-400 hover:text-white transition-colors rounded-full hover:bg-white/5"
            aria-label="Search news"
          >
            <Search className="w-5 h-5" />
          </button>
        </div>
      </div>
    </header>
  );
}
