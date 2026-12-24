import React, { useState, useEffect, useCallback } from 'react';
import { Search, Loader2, Clock, Newspaper } from 'lucide-react';

interface SearchNewsProps {
  onArticleClick: (article: any) => void;
  initialQuery?: string;
}

export default function SearchNews({ onArticleClick, initialQuery }: SearchNewsProps) {
  const [query, setQuery] = useState(initialQuery || '');
  const [results, setResults] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('recentSearches');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setRecentSearches(parsed);
      } catch {
        // ignore
      }
    }
  }, []);

  const handleSearch = useCallback(async (searchQuery: string) => {
    const cleaned = searchQuery.trim();
    if (!cleaned) return;
    setIsLoading(true);
    setHasSearched(true);
    setErrorMsg('');
    setQuery(cleaned);
    try {
      const res = await fetch(`/api/search-news?q=${encodeURIComponent(cleaned)}`);
      if (!res.ok) throw new Error(`Search failed (${res.status})`);
      const data = await res.json();
      setResults(Array.isArray(data) ? data : []);

      setRecentSearches((prev) => {
        const updated = [cleaned, ...prev.filter((s) => s.toLowerCase() !== cleaned.toLowerCase())].slice(0, 6);
        try {
          localStorage.setItem('recentSearches', JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
    } catch {
      setResults([]);
      setErrorMsg('Could not search news right now. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Auto-run search when navigated from Explore trending topics
  useEffect(() => {
    let pending = initialQuery || '';
    if (!pending) {
      try {
        pending = sessionStorage.getItem('gns_pending_search') || '';
        if (pending) sessionStorage.removeItem('gns_pending_search');
      } catch {
        // ignore
      }
    }
    if (pending) {
      handleSearch(pending);
    }
  }, [initialQuery, handleSearch]);

  useEffect(() => {
    const onTopicEvent = (e: any) => {
      const topic = String(e?.detail || '').trim();
      if (topic) handleSearch(topic);
    };
    window.addEventListener('search-topic', onTopicEvent);
    return () => window.removeEventListener('search-topic', onTopicEvent);
  }, [handleSearch]);

  const formatTime = (dateString: string) => {
    if (!dateString || dateString === 'RECENT') return 'Just now';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    const diff = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
    if (diff < 1) return 'Just now';
    if (diff < 60) return `${diff} min ago`;
    if (diff < 1440) return `${Math.floor(diff / 60)} hours ago`;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-6 pb-24">
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
          <Search className="h-5 w-5 text-gray-400" />
        </div>
        <input
          type="text"
          placeholder="Search news, topics, or keywords..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSearch(query);
          }}
          className="block w-full pl-12 pr-24 py-4 border border-white/10 rounded-2xl leading-5 bg-[#1a1a1a] text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-base transition-all shadow-lg"
        />
        <button
          onClick={() => handleSearch(query)}
          className="absolute right-2 top-2 bottom-2 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-sm transition-colors cursor-pointer"
        >
          Search
        </button>
      </div>

      {!hasSearched && recentSearches.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-gray-400 font-medium text-sm px-2">Recent Searches</h3>
          <div className="flex flex-wrap gap-2">
            {recentSearches.map((term) => (
              <button
                key={term}
                onClick={() => handleSearch(term)}
                className="px-4 py-2 bg-[#1a1a1a] hover:bg-white/10 border border-white/5 rounded-full text-sm font-medium text-gray-300 transition-colors cursor-pointer"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 space-y-4">
          <Loader2 className="w-10 h-10 text-blue-500 animate-spin" />
          <p className="text-gray-400">Searching latest news...</p>
        </div>
      ) : hasSearched ? (
        <div className="space-y-4">
          <h2 className="text-xl font-bold text-white mb-4">Results for &ldquo;{query}&rdquo;</h2>
          {errorMsg ? (
            <div className="text-center py-14 bg-[#1a1a1a] rounded-3xl border border-white/5 space-y-3">
              <p className="text-gray-400">{errorMsg}</p>
              <button
                onClick={() => handleSearch(query)}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-bold cursor-pointer"
              >
                Try Again
              </button>
            </div>
          ) : results.length === 0 ? (
            <div className="text-center py-16 bg-[#1a1a1a] rounded-3xl border border-white/5">
              <p className="text-gray-400 text-lg mb-2">No matching stories found.</p>
              <p className="text-gray-500 text-sm">Try broader keywords like Ghana, Tech, World, or Sports.</p>
            </div>
          ) : (
            <div className="grid gap-4">
              {results.map((item, i) => (
                <article
                  key={`${item.link || i}`}
                  onClick={() => onArticleClick(item)}
                  className="bg-[#1a1a1a] p-4 rounded-2xl border border-white/5 hover:border-white/20 transition-all cursor-pointer flex gap-4"
                >
                  <div className="w-24 h-24 rounded-xl overflow-hidden bg-gradient-to-br from-gray-800 to-[#0a0a0a] flex-shrink-0 flex items-center justify-center relative">
                    <Newspaper className="w-6 h-6 text-white/15" />
                    {(item.image || (item.link && i < 6)) && (
                      <img
                        src={item.image || `/api/og-image?url=${encodeURIComponent(item.link || '')}`}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    )}
                  </div>
                  <div className="flex flex-col justify-between py-1 min-w-0">
                    <span className="text-xs font-bold text-blue-400 uppercase">{item.source}</span>
                    <h3 className="text-white font-bold line-clamp-2 hover:text-blue-400">
                      {item.title}
                    </h3>
                    <div className="text-xs text-gray-500 flex items-center gap-1 mt-2">
                      <Clock className="w-3 h-3" /> {formatTime(item.time)}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
