import React, { useState, useEffect, useCallback, useRef } from 'react';
import { BellRing, BellOff, X, Filter, Check, Zap, ArrowRight } from 'lucide-react';

interface NewsItem {
  id: number;
  source: string;
  time: string;
  title: string;
  summary: string;
  image?: string;
  link?: string;
  isTopStory?: boolean;
}

interface PushNotificationProps {
  newsItems?: NewsItem[];
  onArticleClick?: (article: NewsItem) => void;
}

const CATEGORIES = [
  'Ghana', 'World', 'Politics', 'Business', 'Technology', 'Sports', 'Health',
];

const IMPORTANT_KEYWORDS = [
  'breaking', 'urgent', 'emergency', 'earthquake', 'tsunami', 'war', 'ceasefire',
  'attack', 'missile', 'explosion', 'strike', 'election', 'president', 'parliament',
  'dead', 'killed', 'crash', 'flood', 'outbreak', 'pandemic', 'crisis', 'collapse',
  'bank', 'inflation', 'interest rate', 'summit', 'sanctions', 'arrest', 'ghana',
  'accra', 'alert', 'warning', 'major', 'historic', 'ban', 'resign', 'coup',
];

const SEEN_STORAGE_KEY = 'gns_seen_important_alerts_v1';
const LAST_POPUP_KEY = 'gns_last_alert_popup_ts_v1';
const MIN_POPUP_INTERVAL_MS = 90 * 1000;

function readSeenTitles(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.slice(-80) : []);
  } catch {
    return new Set();
  }
}

function saveSeenTitle(title: string) {
  try {
    const set = readSeenTitles();
    set.add(title);
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(Array.from(set).slice(-80)));
  } catch {
    // ignore storage errors
  }
}

function scoreImportance(item: NewsItem): number {
  const haystack = `${item.title || ''} ${item.summary || ''}`.toLowerCase();
  let score = item.isTopStory ? 2 : 0;
  for (const kw of IMPORTANT_KEYWORDS) {
    if (haystack.includes(kw)) score += 2;
  }
  return score;
}

export default function PushNotification({ newsItems = [], onArticleClick }: PushNotificationProps) {
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [showPreferences, setShowPreferences] = useState(false);
  const [showPermissionPrompt, setShowPermissionPrompt] = useState(false);
  const [activeAlert, setActiveAlert] = useState<NewsItem | null>(null);
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('notifications_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [importantOnly, setImportantOnly] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('notifications_important_only');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [selectedInterests, setSelectedInterests] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('notification_interests');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return CATEGORIES;
  });

  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission);
      const dismissedBefore = localStorage.getItem('gns_notif_prompt_dismissed') === '1';
      if (Notification.permission === 'default' && !dismissedBefore && enabled) {
        const promptTimer = setTimeout(() => setShowPermissionPrompt(true), 4500);
        return () => clearTimeout(promptTimer);
      }
    }
  }, [enabled]);

  // Listen for menu events from the 3-dot GlobalMenu
  useEffect(() => {
    const handleOpenSettings = () => setShowPreferences(true);
    const handleToggle = (e: any) => {
      const next = typeof e?.detail?.enabled === 'boolean' ? e.detail.enabled : !enabled;
      setEnabled(next);
      try {
        localStorage.setItem('notifications_enabled', String(next));
      } catch {
        // ignore
      }
      if (!next) {
        setActiveAlert(null);
        setShowPermissionPrompt(false);
      }
      window.dispatchEvent(new CustomEvent('notifications-state-changed', { detail: { enabled: next } }));
    };

    window.addEventListener('open-notification-settings', handleOpenSettings);
    window.addEventListener('toggle-notifications', handleToggle);
    return () => {
      window.removeEventListener('open-notification-settings', handleOpenSettings);
      window.removeEventListener('toggle-notifications', handleToggle);
    };
  }, [enabled]);

  const toggleInterest = (category: string) => {
    const updated = selectedInterests.includes(category)
      ? selectedInterests.filter((c) => c !== category)
      : [...selectedInterests, category];
    setSelectedInterests(updated);
    try {
      localStorage.setItem('notification_interests', JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const toggleImportantOnly = () => {
    const next = !importantOnly;
    setImportantOnly(next);
    try {
      localStorage.setItem('notifications_important_only', String(next));
    } catch {
      // ignore
    }
  };

  const toggleEnabled = () => {
    const next = !enabled;
    setEnabled(next);
    try {
      localStorage.setItem('notifications_enabled', String(next));
    } catch {
      // ignore
    }
    if (!next) setActiveAlert(null);
    window.dispatchEvent(new CustomEvent('notifications-state-changed', { detail: { enabled: next } }));
  };

  const setupFCM = async () => {
    try {
      const [{ messaging }, { getToken, onMessage }] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/messaging'),
      ]);
      const msg = await messaging();
      if (!msg) return;
      try {
        await getToken(msg);
      } catch {
        // VAPID key optional; in-app breaking alerts still work
      }
      onMessage(msg, (payload) => {
        if (!enabled || !payload.notification) return;
        const incoming: NewsItem = {
          id: Date.now(),
          source: 'Breaking Alert',
          time: new Date().toISOString(),
          title: payload.notification.title || 'Important News Alert',
          summary: payload.notification.body || '',
          isTopStory: true,
        };
        setActiveAlert(incoming);
      });
    } catch {
      // ignore unsupported messaging environments
    }
  };

  const requestPermission = async () => {
    if (!('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      setShowPermissionPrompt(false);
      if (result === 'granted') {
        setupFCM();
      }
    } catch {
      setShowPermissionPrompt(false);
    }
  };

  const dismissPermissionPrompt = () => {
    setShowPermissionPrompt(false);
    try {
      localStorage.setItem('gns_notif_prompt_dismissed', '1');
    } catch {
      // ignore
    }
  };

  const triggerAlertPopup = useCallback(
    (item: NewsItem) => {
      setActiveAlert(item);
      saveSeenTitle(item.title);
      try {
        localStorage.setItem(LAST_POPUP_KEY, String(Date.now()));
      } catch {
        // ignore
      }

      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = setTimeout(() => setActiveAlert(null), 11000);

      // Optional native OS notification when granted (safely wrapped for mobile browsers)
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const n = new Notification(`Breaking · ${item.source}`, {
            body: item.title,
            icon: '/logo-sm.png',
            tag: `gns-important-${item.id}`,
          });
          n.onclick = () => {
            window.focus();
            if (onArticleClick) onArticleClick(item);
          };
        } catch {
          // Mobile Chrome disallows direct Notification constructor without SW
        }
      }
    },
    [onArticleClick]
  );

  // Pick at most ONE important / breaking story to pop up on screen (no unnecessary spam)
  useEffect(() => {
    if (!enabled || newsItems.length === 0) return;

    const lastShown = (() => {
      try {
        return Number(localStorage.getItem(LAST_POPUP_KEY) || 0);
      } catch {
        return 0;
      }
    })();
    if (Date.now() - lastShown < MIN_POPUP_INTERVAL_MS) return;

    const seen = readSeenTitles();
    const minScore = importantOnly ? 4 : 2;
    const candidates = newsItems
      .slice(0, 20)
      .filter((item) => item.title && !seen.has(item.title))
      .map((item) => ({ item, score: scoreImportance(item) }))
      .filter(({ item, score }) => {
        if (score < minScore) return false;
        if (selectedInterests.length === 0) return false;
        // Allow breaking/urgent stories regardless of category, otherwise match interests
        if (score >= 6) return true;
        const text = `${item.title} ${item.summary} ${item.source}`.toLowerCase();
        return selectedInterests.some((interest) => text.includes(interest.toLowerCase()));
      })
      .sort((a, b) => b.score - a.score);

    if (candidates.length === 0) return;

    const popupTimer = setTimeout(() => {
      triggerAlertPopup(candidates[0].item);
    }, 3500);

    return () => clearTimeout(popupTimer);
  }, [enabled, importantOnly, newsItems, selectedInterests, triggerAlertPopup]);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };
  }, []);

  return (
    <>
      {/* Important / Breaking News On-Screen Pop-up Banner */}
      {activeAlert && (
        <div
          role="alert"
          className="fixed top-20 left-4 right-4 sm:left-auto sm:right-4 sm:w-96 z-[95] bg-[#121826]/95 backdrop-blur-xl border border-red-500/40 rounded-2xl p-4 shadow-2xl shadow-red-950/30"
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-500/20 border border-red-500/30 flex items-center justify-center flex-shrink-0">
              <Zap className="w-4 h-4 text-red-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-red-400">
                  Important Alert · {activeAlert.source}
                </span>
                <button
                  onClick={() => setActiveAlert(null)}
                  className="text-gray-500 hover:text-white transition-colors cursor-pointer"
                  aria-label="Dismiss alert"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm font-bold text-white leading-snug line-clamp-2">
                {activeAlert.title}
              </p>
              <button
                onClick={() => {
                  const target = activeAlert;
                  setActiveAlert(null);
                  if (onArticleClick) onArticleClick(target);
                }}
                className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-bold text-blue-400 hover:text-blue-300 cursor-pointer"
              >
                <span>Read Story</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notification Settings Modal (opened from 3-dot menu) */}
      {showPreferences && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md bg-[#111111] rounded-2xl border border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-white/5">
              <div className="flex items-center gap-2">
                <Filter className="w-5 h-5 text-blue-500" />
                <h2 className="text-lg font-bold text-white tracking-tight">Notification Settings</h2>
              </div>
              <button
                onClick={() => setShowPreferences(false)}
                className="text-gray-400 hover:text-white transition-colors cursor-pointer"
                aria-label="Close notification settings"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
                <div>
                  <div className="text-sm font-bold text-white">Enable Alerts</div>
                  <div className="text-xs text-gray-400">Pop up major updates on screen</div>
                </div>
                <button
                  onClick={toggleEnabled}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    enabled ? 'bg-blue-600 text-white' : 'bg-white/10 text-gray-400'
                  }`}
                >
                  {enabled ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
                <div>
                  <div className="text-sm font-bold text-white">Important News Only</div>
                  <div className="text-xs text-gray-400">Skip minor stories and avoid spam</div>
                </div>
                <button
                  onClick={toggleImportantOnly}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    importantOnly ? 'bg-emerald-600 text-white' : 'bg-white/10 text-gray-400'
                  }`}
                >
                  {importantOnly ? 'ON' : 'ALL'}
                </button>
              </div>

              {typeof window !== 'undefined' && 'Notification' in window && permission !== 'granted' && (
                <button
                  onClick={requestPermission}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <BellRing className="w-4 h-4" />
                  <span>Allow Browser Pop-up Alerts</span>
                </button>
              )}

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2.5">
                  Topics You Care About
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {CATEGORIES.map((category) => (
                    <button
                      key={category}
                      onClick={() => toggleInterest(category)}
                      className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                        selectedInterests.includes(category)
                          ? 'bg-blue-600/15 border-blue-500/50 text-blue-300'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:bg-white/10'
                      }`}
                    >
                      <span className="text-sm font-medium">{category}</span>
                      {selectedInterests.includes(category) && <Check className="w-4 h-4" />}
                    </button>
                  ))}
                </div>
              </div>

              {!enabled && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs flex items-center gap-2.5">
                  <BellOff className="w-4 h-4 flex-shrink-0" />
                  <span>Alerts are turned off. Enable above to receive breaking news pop-ups.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* One-time compact browser alert opt-in */}
      {showPermissionPrompt && !activeAlert && (
        <div className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-80 bg-[#1a1a1a] border border-white/10 rounded-2xl p-4 shadow-2xl z-[90] flex items-start gap-3">
          <div className="w-9 h-9 bg-blue-600/20 rounded-full flex items-center justify-center flex-shrink-0">
            <BellRing className="w-4 h-4 text-blue-400" />
          </div>
          <div className="flex-1">
            <h4 className="text-white font-semibold text-sm mb-0.5">Important Alerts Only</h4>
            <p className="text-gray-400 text-xs mb-3">
              Get pop-up alerts only for breaking and major news.
            </p>
            <div className="flex gap-2">
              <button
                onClick={requestPermission}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                Enable
              </button>
              <button
                onClick={dismissPermissionPrompt}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                Not Now
              </button>
            </div>
          </div>
          <button onClick={dismissPermissionPrompt} className="text-gray-500 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
