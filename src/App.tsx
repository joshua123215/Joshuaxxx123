import React, { useState, useEffect, Suspense, useRef, useCallback } from 'react';
import { Home, Film, Loader2, Compass, User as UserIcon, Video } from 'lucide-react';
import GlobalMenu from './components/GlobalMenu';
import GlobalHeader from './components/GlobalHeader';
import ErrorBoundary from './components/ErrorBoundary';
import NewsFeed from './components/NewsFeed';
import type { User } from 'firebase/auth';
import { isAdminUser } from './utils/admin';
import { fetchPlatformStatus } from './utils/geo';

const ActiveDownloadsBar = React.lazy(() => import('./components/ActiveDownloadsBar'));
const PushNotification = React.lazy(() => import('./components/PushNotification'));
const LiveBroadcasts = React.lazy(() => import('./components/LiveBroadcasts'));
const AuthModal = React.lazy(() => import('./components/AuthModal'));
const MovieSearch = React.lazy(() => import('./components/MovieSearch'));
const AdminDashboard = React.lazy(() => import('./components/AdminDashboard'));
const ArticleView = React.lazy(() => import('./components/ArticleView'));
const Bookmarks = React.lazy(() => import('./components/Bookmarks'));
const Profile = React.lazy(() => import('./components/Profile'));
const SearchNews = React.lazy(() => import('./components/SearchNews'));
const Explore = React.lazy(() => import('./components/Explore'));
const AdFreeMovies = React.lazy(() => import('./components/AdFreeMovies'));
const AIContentAutomation = React.lazy(() => import('./components/AIContentAutomation'));
const PromoPosterStudio = React.lazy(() => import('./components/PromoPosterStudio'));

const NEWS_STORAGE_PREFIX = 'gns_news_cache_v1:';
const NEWS_STORAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function readCachedNewsFromStorage(category: string): { items: any[]; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(`${NEWS_STORAGE_PREFIX}${category}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.items) || parsed.items.length === 0) return null;
    if (typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt > NEWS_STORAGE_MAX_AGE_MS) {
      return null;
    }
    return { items: parsed.items, savedAt: parsed.savedAt || 0 };
  } catch {
    return null;
  }
}

function writeCachedNewsToStorage(category: string, items: any[]) {
  try {
    if (!Array.isArray(items) || items.length === 0) return;
    localStorage.setItem(
      `${NEWS_STORAGE_PREFIX}${category}`,
      JSON.stringify({ items: items.slice(0, 36), savedAt: Date.now() })
    );
  } catch {
    // ignore storage quota errors
  }
}


export default function App() {
  const resolveViewFromHash = (hash: string) => {
    if (hash === '#promo' || hash === '#promotion') return 'promo';
    if (hash === '#automation') return 'automation';
    if (hash === '#movies' || hash.startsWith('#movies?')) return 'movies';
    if (hash === '#adfree' || hash.startsWith('#adfree?')) return 'adfree';
    if (hash === '#explore') return 'explore';
    if (hash === '#saved') return 'saved';
    if (hash === '#profile') return 'profile';
    if (hash === '#search') return 'search';
    if (hash === '#admin') return 'admin';
    return 'news';
  };

  const [currentView, setCurrentView] = useState(() => resolveViewFromHash(window.location.hash));

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  
  const [activeCategory, setActiveCategory] = useState(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#category=')) {
      const cat = decodeURIComponent(hash.split('=')[1]);
      return cat;
    }
    return "Top Stories";
  });

  const initialCache = readCachedNewsFromStorage(activeCategory);
  const [newsItems, setNewsItems] = useState<any[]>(() => initialCache?.items || []);
  const [isLoadingNews, setIsLoadingNews] = useState(() => !initialCache?.items?.length);
  const [selectedArticle, setSelectedArticle] = useState<any>(null);
  const cachedNewsRef = useRef<Record<string, any[]>>(
    initialCache?.items ? { [activeCategory]: initialCache.items } : {}
  );
  const inFlightCategoryRef = useRef<string | null>(null);
  const [newsError, setNewsError] = useState(false);

  const [showDeferredWidgets, setShowDeferredWidgets] = useState(false);
  const [hasDriveJobs, setHasDriveJobs] = useState(() => {
    try {
      const raw = localStorage.getItem('gn_tracked_drive_jobs_v1');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncDriveBar = () => {
      try {
        const raw = localStorage.getItem('gn_tracked_drive_jobs_v1');
        const parsed = raw ? JSON.parse(raw) : [];
        setHasDriveJobs(Array.isArray(parsed) && parsed.length > 0);
      } catch {
        setHasDriveJobs(false);
      }
    };
    window.addEventListener('gn-drive-jobs-changed', syncDriveBar);
    return () => window.removeEventListener('gn-drive-jobs-changed', syncDriveBar);
  }, []);

  useEffect(() => {
    const statusTimer = setTimeout(() => {
      fetchPlatformStatus();
    }, 2000);
    const widgetTimer = setTimeout(() => {
      setShowDeferredWidgets(true);
    }, 2500);
    const handleStatusChanged = () => {
      setUser(prev => (prev ? { ...prev } as User : null));
    };
    window.addEventListener('platform-status-changed', handleStatusChanged);
    return () => {
      clearTimeout(statusTimer);
      clearTimeout(widgetTimer);
      window.removeEventListener('platform-status-changed', handleStatusChanged);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const initAuth = async () => {
      try {
        const [{ onAuthStateChanged }, { auth }] = await Promise.all([
          import('firebase/auth'),
          import('./lib/firebaseAuth'),
        ]);
        if (cancelled) return;
        unsubscribe = onAuthStateChanged(auth, (currentUser) => {
          setUser(currentUser);
        });
      } catch (err) {
        console.warn('Auth initialization deferred error:', err);
      }
    };

    const timer = setTimeout(initAuth, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (unsubscribe) unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (currentView && currentView !== 'news' && currentView !== 'article') {
      const currentHash = window.location.hash;
      const preservesParams =
        (currentView === 'movies' && currentHash.startsWith('#movies?')) ||
        (currentView === 'adfree' && currentHash.startsWith('#adfree?'));
      if (!preservesParams && currentHash !== `#${currentView}`) {
        window.location.hash = currentView;
      }
    } else if (currentView === 'news' && !window.location.hash.startsWith('#category=')) {
      if (window.location.hash) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, [currentView]);

  useEffect(() => {
    const handleHashChange = () => {
      const nextView = resolveViewFromHash(window.location.hash);
      setCurrentView(nextView);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    const handleNavigate = (e: any) => setCurrentView(e.detail);
    window.addEventListener('navigate', handleNavigate);
    return () => window.removeEventListener('navigate', handleNavigate);
  }, []);

  const fetchRealtimeNews = useCallback(async (category: string = "Top Stories", forceRefresh = false) => {
    const memCached = cachedNewsRef.current[category];
    const storageCached = !memCached ? readCachedNewsFromStorage(category) : null;
    const instantItems = memCached?.length ? memCached : storageCached?.items || null;

    if (instantItems && instantItems.length > 0) {
      cachedNewsRef.current[category] = instantItems;
      setNewsItems(instantItems);
      setNewsError(false);
      setIsLoadingNews(false);
      if (!forceRefresh && memCached?.length) {
        return;
      }
    }

    if (inFlightCategoryRef.current === category) return;
    inFlightCategoryRef.current = category;
    if (!instantItems || instantItems.length === 0) {
      setIsLoadingNews(true);
      setNewsItems([]);
    }
    setNewsError(false);

    const requestUrl = `/api/news?category=${encodeURIComponent(category)}${forceRefresh ? '&refresh=1' : ''}`;
    let lastError: unknown = null;

    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), attempt === 0 ? 18000 : 25000);
        try {
          const response = await fetch(requestUrl, { signal: controller.signal });
          clearTimeout(timeoutId);
          if (!response.ok) {
            throw new Error(`News HTTP ${response.status}`);
          }
          const data = await response.json();
          if (Array.isArray(data) && data.length > 0) {
            cachedNewsRef.current[category] = data;
            writeCachedNewsToStorage(category, data);
            setNewsItems(data);
            setNewsError(false);
            return;
          }
          if (Array.isArray(data) && data.length === 0 && attempt === 2) {
            if (!instantItems?.length) setNewsError(true);
            return;
          }
        } catch (err) {
          clearTimeout(timeoutId);
          lastError = err;
          if (attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
          }
        }
      }
      if (lastError) {
        console.error("Error fetching news:", lastError);
        if (!instantItems || instantItems.length === 0) {
          setNewsError(true);
          setNewsItems([]);
        }
      }
    } finally {
      setIsLoadingNews(false);
      if (inFlightCategoryRef.current === category) {
        inFlightCategoryRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    fetchRealtimeNews(activeCategory, false);
  }, [activeCategory, fetchRealtimeNews]);

  const handleArticleClick = (article: any) => {
    setSelectedArticle(article);
    setCurrentView('article');
  };

  const renderContent = () => {
    switch (currentView) {
      case 'promo':
      case 'promotion':
        return <PromoPosterStudio onBack={() => setCurrentView('news')} />;
      case 'automation':
        return <AIContentAutomation user={user} onOpenAuth={() => setIsAuthModalOpen(true)} />;

      case 'adfree':
        return <AdFreeMovies user={user} />;
      case 'movies':
        return <MovieSearch />;
      case 'search':
        return <SearchNews onArticleClick={handleArticleClick} />;
      case 'explore':
        return <Explore onArticleClick={handleArticleClick} trendingNews={newsItems} />;
      case 'saved':
        return <Bookmarks user={user} onArticleClick={handleArticleClick} />;
      case 'profile':
        return (
          <Profile 
            user={user} 
            onOpenAuth={() => setIsAuthModalOpen(true)} 
            onViewBookmarks={() => setCurrentView('saved')} 
            onViewAdmin={() => setCurrentView('admin')}
          />
        );
      case 'admin':
        return isAdminUser(user) ? (
          <AdminDashboard />
        ) : (
          <NewsFeed 
            newsItems={newsItems} 
            isLoading={isLoadingNews} 
            hasError={newsError} 
            onArticleClick={handleArticleClick} 
            onRefresh={() => fetchRealtimeNews(activeCategory, true)} 
            activeCategory={activeCategory} 
            onCategoryChange={(cat) => { setActiveCategory(cat); window.location.hash = `category=${encodeURIComponent(cat)}`; fetchRealtimeNews(cat); }} 
          />
        );
      case 'article':
        return selectedArticle ? (
          <ArticleView 
            article={selectedArticle} 
            onBack={() => setCurrentView('news')} 
            user={user} 
            onOpenAuth={() => setIsAuthModalOpen(true)}
          />
        ) : (
          <NewsFeed 
            newsItems={newsItems} 
            isLoading={isLoadingNews} 
            hasError={newsError} 
            onArticleClick={handleArticleClick} 
            onRefresh={() => fetchRealtimeNews(activeCategory, true)} 
            activeCategory={activeCategory} 
            onCategoryChange={(cat) => { setActiveCategory(cat); window.location.hash = `category=${encodeURIComponent(cat)}`; fetchRealtimeNews(cat); }} 
          />
        );
      case 'news':
      default:
        return (
          <NewsFeed 
            newsItems={newsItems} 
            isLoading={isLoadingNews} 
            hasError={newsError} 
            onArticleClick={handleArticleClick} 
            onRefresh={() => fetchRealtimeNews(activeCategory, true)} 
            activeCategory={activeCategory} 
            onCategoryChange={(cat) => { setActiveCategory(cat); window.location.hash = `category=${encodeURIComponent(cat)}`; fetchRealtimeNews(cat); }} 
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white font-sans selection:bg-blue-500/30 pb-20 lg:pb-0 relative flex flex-col">
      <GlobalMenu />
      {showDeferredWidgets && (
        <Suspense fallback={null}>
          <PushNotification />
        </Suspense>
      )}
      
      {/* Hide header on article view for immersive reading */}
      {currentView !== 'article' && (
        <GlobalHeader 
          onSearchClick={() => setCurrentView('search')} 
          onNotificationClick={() => {}} 
          user={user}
          onOpenAuth={() => setIsAuthModalOpen(true)}
        />
      )}
      
      <main className="flex-1 w-full max-w-7xl mx-auto min-h-screen pt-4 pb-24">
        {hasDriveJobs && (
          <Suspense fallback={null}>
            <ActiveDownloadsBar />
          </Suspense>
        )}
        <ErrorBoundary>
          <Suspense fallback={<div className="flex items-center justify-center min-h-[50vh]"><Loader2 className="w-8 h-8 text-blue-500 animate-spin" /></div>}>
            {renderContent()}
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Mobile Bottom Navigation */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-[#0a0a0a]/95 backdrop-blur-xl border-t border-white/5 flex items-center justify-around p-2 pb-safe z-40">
        <button 
          onClick={() => setCurrentView('news')}
          className={`flex flex-col items-center gap-1 p-2 ${currentView === 'news' || currentView === 'article' ? 'text-white' : 'text-gray-500 hover:text-gray-300'}`}
        >
          <Home className={`w-6 h-6 ${currentView === 'news' || currentView === 'article' ? 'fill-current' : ''}`} />
          <span className="text-[10px] font-medium">Home</span>
        </button>
        
        <button 
          onClick={() => setCurrentView('explore')}
          className={`flex flex-col items-center gap-1 p-2 ${currentView === 'explore' ? 'text-white' : 'text-gray-500 hover:text-gray-300'}`}
        >
          <Compass className={`w-6 h-6 ${currentView === 'explore' ? 'fill-current' : ''}`} />
          <span className="text-[10px] font-medium">Explore</span>
        </button>

        <button 
          onClick={() => setCurrentView('movies')}
          className={`flex flex-col items-center gap-1 p-2 ${currentView === 'movies' || currentView === 'adfree' ? 'text-white' : 'text-gray-500 hover:text-gray-300'}`}
        >
          <Film className={`w-6 h-6 ${currentView === 'movies' || currentView === 'adfree' ? 'fill-current' : ''}`} />
          <span className="text-[10px] font-medium">Movies</span>
        </button>

        <button 
          onClick={() => setCurrentView('automation')}
          className={`flex flex-col items-center gap-1 p-2 ${currentView === 'automation' ? 'text-blue-400' : 'text-gray-500 hover:text-gray-300'}`}
        >
          <Video className={`w-6 h-6 ${currentView === 'automation' ? 'fill-current' : ''}`} />
          <span className="text-[10px] font-medium">AI Videos</span>
        </button>

        <button 
          onClick={() => setCurrentView('profile')}
          className={`flex flex-col items-center gap-1 p-2 ${currentView === 'profile' ? 'text-white' : 'text-gray-500 hover:text-gray-300'}`}
        >
          {user && user.photoURL ? (
             <img src={user.photoURL} alt="User" className="w-6 h-6 rounded-full border border-white/20" />
          ) : (
             <UserIcon className={`w-6 h-6 ${currentView === 'profile' ? 'fill-current' : ''}`} />
          )}
          <span className="text-[10px] font-medium">Profile</span>
        </button>
      </div>

      {showDeferredWidgets && (
        <Suspense fallback={null}>
          <LiveBroadcasts />
        </Suspense>
      )}
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
        </Suspense>
      )}

    </div>
  );
}
