import React, { useEffect, useMemo, useState } from 'react';
import { TrendingUp, Clock, ArrowRight, Film, Flame, Newspaper } from 'lucide-react';

interface ExploreProps {
  onArticleClick: (article: any) => void;
  trendingNews: any[];
  onTopicSelect?: (topic: string) => void;
}

const CURATED_TOPICS = [
  'Ghana',
  'Technology',
  'Artificial Intelligence',
  'World',
  'Politics',
  'Business',
  'Sports',
  'Entertainment',
  'Health',
  'Climate',
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'been', 'will',
  'what', 'when', 'where', 'your', 'about', 'after', 'over', 'into', 'more',
  'says', 'said', 'could', 'would', 'should', 'their', 'there', 'they', 'them',
  'than', 'then', 'news', 'just', 'like', 'some', 'very', 'back', 'down', 'amid',
  'how', 'why', 'who', 'all', 'new', 'now', 'out', 'off', 'one', 'two', 'three',
  'over', 'under', 'first', 'last', 'year', 'years', 'days', 'week', 'month',
]);

function extractLiveTopics(items: any[]): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const words = String(item?.title || '')
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase()));
    const uniqueInTitle = new Set(words.map((w) => w.toLowerCase()));
    for (const lower of uniqueInTitle) {
      counts.set(lower, (counts.get(lower) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));
}

export default function Explore({ onArticleClick, trendingNews, onTopicSelect }: ExploreProps) {
  const [fallbackStories, setFallbackStories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const stories = trendingNews.length > 0 ? trendingNews : fallbackStories;

  useEffect(() => {
    if (trendingNews.length > 0) return;
    let active = true;
    setIsLoading(true);
    fetch('/api/news?category=Top+Stories')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (active && Array.isArray(data)) {
          setFallbackStories(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trendingNews.length]);

  const liveTopics = useMemo(() => extractLiveTopics(stories), [stories]);
  const allTopics = useMemo(() => {
    const merged = [...liveTopics, ...CURATED_TOPICS];
    const seen = new Set<string>();
    return merged.filter((t) => {
      const k = t.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 12);
  }, [liveTopics]);

  const handleTopicClick = (topic: string) => {
    if (onTopicSelect) {
      onTopicSelect(topic);
      return;
    }
    try {
      sessionStorage.setItem('gns_pending_search', topic);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('search-topic', { detail: topic }));
    window.dispatchEvent(new CustomEvent('navigate', { detail: 'search' }));
  };

  const formatTime = (dateString: string) => {
    if (!dateString || dateString === 'RECENT') return 'Just now';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    const diff = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
    if (diff < 1) return 'Just now';
    if (diff < 60) return `${diff}m ago`;
    const hours = Math.floor(diff / 60);
    if (hours < 24) return `${hours}h ago`;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-8 pb-24">
      <div className="flex flex-wrap justify-between items-center gap-4 mb-2">
        <div>
          <h2 className="text-2xl font-black text-white tracking-tight flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-blue-500" /> Explore
          </h2>
          <p className="text-gray-400 text-sm mt-1">
            Tap any trending topic to load real-time stories
          </p>
        </div>
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'movies' }))}
          className="px-4 py-2 bg-[#1a1a1a] hover:bg-white/10 border border-blue-500/30 text-blue-400 hover:text-blue-300 rounded-xl font-bold text-sm transition-all flex items-center gap-2 shadow-lg cursor-pointer"
        >
          <Film className="w-4 h-4" />
          <span>Movies</span>
        </button>
      </div>

      <div className="space-y-8">
        <div>
          <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
            <Flame className="w-5 h-5 text-orange-500" /> Trending Topics
          </h3>
          <div className="flex flex-wrap gap-2">
            {allTopics.map((topic, idx) => (
              <button
                key={topic}
                onClick={() => handleTopicClick(topic)}
                className={`px-4 py-2 rounded-full text-sm font-medium transition-colors cursor-pointer border ${
                  idx < liveTopics.length
                    ? 'bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/40 text-blue-300 hover:text-white'
                    : 'bg-[#1a1a1a] hover:bg-white/10 border-white/10 text-gray-300 hover:text-white'
                }`}
              >
                #{topic}
              </button>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
            <Clock className="w-5 h-5 text-blue-500" /> Top Trending Stories
          </h3>

          {isLoading && stories.length === 0 ? (
            <div className="space-y-3 animate-pulse">
              {[0, 1, 2, 3, 4].map((n) => (
                <div key={n} className="h-20 bg-[#1a1a1a] rounded-2xl border border-white/5" />
              ))}
            </div>
          ) : stories.length === 0 ? (
            <div className="text-center py-12 bg-[#1a1a1a] rounded-2xl border border-white/5">
              <p className="text-gray-400 text-sm">No trending stories available right now.</p>
            </div>
          ) : (
            <div className="grid gap-3">
              {stories.slice(0, 10).map((item, index) => (
                <article
                  key={`${item.id || index}-${item.title}`}
                  onClick={() => onArticleClick(item)}
                  className="flex items-center gap-4 p-3 rounded-2xl bg-[#141414] border border-white/5 hover:border-white/20 group cursor-pointer transition-all"
                >
                  <span className="text-2xl font-black text-white/15 group-hover:text-blue-400/50 transition-colors w-8 text-center flex-shrink-0">
                    {(index + 1).toString().padStart(2, '0')}
                  </span>
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-gradient-to-br from-gray-800 to-[#0a0a0a] flex-shrink-0 flex items-center justify-center relative">
                    <Newspaper className="w-5 h-5 text-white/15" />
                    {item.image && (
                      <img
                        src={item.image}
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
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-gray-500 font-semibold mb-1">
                      <span className="text-blue-400 uppercase truncate">{item.source}</span>
                      <span>&bull;</span>
                      <span className="flex-shrink-0">{formatTime(item.time)}</span>
                    </div>
                    <h4 className="text-white text-sm sm:text-base font-semibold group-hover:text-blue-400 transition-colors line-clamp-2">
                      {item.title}
                    </h4>
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-600 group-hover:text-blue-400 transform group-hover:translate-x-1 transition-all flex-shrink-0" />
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
