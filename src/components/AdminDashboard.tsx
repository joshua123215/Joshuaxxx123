import React, { useEffect, useState } from 'react';
import { collection, getDocs, query, orderBy } from 'firebase/firestore';
import axios from 'axios';
import { auth, db } from '../lib/firebase';
import {
  Users, Mail, ShieldCheck, RefreshCw, Printer, Download, CheckCircle,
  Activity, Newspaper, Film, HardDrive, Video, CreditCard, BarChart3, Clock, Check, X
} from 'lucide-react';
import { ADMIN_EMAIL } from '../utils/subscription';
import { syncUserCountToServer } from '../utils/geo';
import AdminVoiceSettingsPanel from './AdminVoiceSettingsPanel';
import OfflineFlixAdminPanel from './OfflineFlixAdminPanel';

interface DeliveryStatsPayload {
  generatedAt: string;
  serverUptimeSec: number;
  delivery: {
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
  };
  drive: {
    total: number;
    completed: number;
    active: number;
    failed: number;
    cancelled: number;
    recentJobs: Array<{
      jobId: string;
      title: string;
      quality: string;
      status: string;
      progressPercent: number;
      targetFileName: string;
      createdAt: number;
    }>;
  };
  payments: {
    totalUsersTracked: number;
    minUsersForPaywall: number;
    adminOverridePaywall: boolean;
    totalTransactions: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
    totalGhsApproved: number;
    recentTransactions: Array<{
      id: string;
      userPhone: string;
      userEmail: string;
      network: string;
      amountGhs: number;
      status: 'pending' | 'approved' | 'rejected';
      reference?: string;
      createdAt: string;
    }>;
  };
  automation: {
    totalAccounts: number;
    totalSchedules: number;
    activeAutoSchedules: number;
    totalJobs: number;
    completedVideos: number;
    failedVideos: number;
    activeVideos: number;
    totalRenderedMb: number;
    totalVoiceCharactersUsed: number;
    totalVoiceApiCalls: number;
    totalVoiceCacheHits: number;
    recentJobs: Array<{
      id: string;
      userEmail: string;
      category: string;
      platform: string;
      status: string;
      title: string;
      createdAt: string;
    }>;
  };
}

function formatUptime(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${totalSec % 60}s`;
}

export default function AdminDashboard() {
  const [users, setUsers] = useState<any[]>([]);
  const [deliveryStats, setDeliveryStats] = useState<DeliveryStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [txBusyId, setTxBusyId] = useState<string | null>(null);

  const activeAdminEmail = auth.currentUser?.email || ADMIN_EMAIL;

  const fetchAllAdminData = async () => {
    setLoading(true);
    setError('');
    try {
      const [usersResult, statsResult] = await Promise.allSettled([
        getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc'))),
        axios.get<DeliveryStatsPayload>('/api/admin/delivery-stats', {
          headers: { 'x-admin-email': activeAdminEmail }
        })
      ]);

      if (usersResult.status === 'fulfilled') {
        const fetchedUsers = usersResult.value.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        }));
        setUsers(fetchedUsers);
        syncUserCountToServer(fetchedUsers.length);
      } else {
        setError('Failed to load Firestore user analytics. Make sure you are signed in as an admin.');
      }

      if (statsResult.status === 'fulfilled') {
        setDeliveryStats(statsResult.value.data);
      }
    } catch (err: any) {
      console.error('Error fetching admin dashboard data:', err);
      setError('Failed to load admin analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllAdminData();
  }, []);

  const handleTransactionAction = async (transactionId: string, action: 'approve' | 'reject') => {
    setTxBusyId(transactionId);
    try {
      await axios.post(
        '/api/payment/admin/action',
        { transactionId, action },
        { headers: { 'x-admin-email': activeAdminEmail } }
      );
      await fetchAllAdminData();
    } catch (err) {
      console.error('Transaction update failed:', err);
    } finally {
      setTxBusyId(null);
    }
  };

  const handleExportReport = () => {
    if (!deliveryStats) return;
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), registeredUsers: users.length, ...deliveryStats }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `globalnews-delivery-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !deliveryStats && users.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="animate-spin w-8 h-8 border-4 border-yellow-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  const d = deliveryStats?.delivery;
  const drv = deliveryStats?.drive;
  const pay = deliveryStats?.payments;
  const auto = deliveryStats?.automation;
  const categoryEntries = Object.entries(d?.categoryDeliveries || {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">Admin Dashboard</h1>
            <span className="px-3 py-1 bg-yellow-500/20 border border-yellow-500/30 text-yellow-300 text-xs font-bold rounded-full flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              Joshua Ocansey ({activeAdminEmail})
            </span>
          </div>
          <p className="text-gray-400 text-sm mt-1">
            Full access to site deliveries, traffic volume, news &amp; movie distribution, AI video rendering, and member analytics.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {deliveryStats && (
            <button
              onClick={handleExportReport}
              className="px-3.5 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          )}
          <button
            onClick={fetchAllAdminData}
            className="px-4 py-2 bg-white/10 hover:bg-white/15 text-white text-xs font-semibold rounded-xl flex items-center gap-2 transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Data</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-4 rounded-xl text-sm">
          {error}
        </div>
      )}

      {/* Primary Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#1a1a1a] rounded-2xl p-5 border border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Registered Users</p>
              <h2 className="text-2xl font-black text-white mt-0.5">{users.length}</h2>
            </div>
          </div>
        </div>

        <div className="bg-[#1a1a1a] rounded-2xl p-5 border border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Site Visits / API Hits</p>
              <h2 className="text-2xl font-black text-white mt-0.5">
                {(d?.totalPageVisits ?? 0).toLocaleString()} <span className="text-xs font-medium text-gray-400">/ {(d?.totalApiRequests ?? 0).toLocaleString()}</span>
              </h2>
            </div>
          </div>
        </div>

        <div className="bg-[#1a1a1a] rounded-2xl p-5 border border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-400">
              <Newspaper className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">News Articles Delivered</p>
              <h2 className="text-2xl font-black text-white mt-0.5">{(d?.newsArticlesDelivered ?? 0).toLocaleString()}</h2>
            </div>
          </div>
        </div>

        <div className="bg-[#1a1a1a] rounded-2xl p-5 border border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-purple-500/10 flex items-center justify-center text-purple-400">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Movies &amp; Trailers</p>
              <h2 className="text-2xl font-black text-white mt-0.5">
                {((d?.movieQueriesDelivered ?? 0) + (d?.movieTrailersDelivered ?? 0)).toLocaleString()}
              </h2>
            </div>
          </div>
        </div>
      </div>

      {/* Detailed Site Delivery Telemetry */}
      <div className="bg-[#1a1a1a] rounded-3xl border border-white/5 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-5 h-5 text-blue-400" />
            <div>
              <h2 className="text-lg font-extrabold text-white">Live Site Delivery &amp; Traffic Breakdown</h2>
              <p className="text-xs text-gray-400">
                Real-time totals served by the backend since {d?.startedAt ? new Date(d.startedAt).toLocaleDateString() : 'startup'}
              </p>
            </div>
          </div>
          {deliveryStats && (
            <span className="inline-flex items-center gap-1.5 text-xs text-gray-300 bg-white/5 px-3 py-1.5 rounded-xl border border-white/10">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              Server Uptime: {formatUptime(deliveryStats.serverUptimeSec)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-black/30 border border-white/5 rounded-2xl p-4">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">RSS Feeds Served</p>
            <p className="text-xl font-black text-white mt-1">{(d?.newsFeedsDelivered ?? 0).toLocaleString()}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{(d?.newsSearchesDelivered ?? 0).toLocaleString()} searches</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-4">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Movie Catalogs</p>
            <p className="text-xl font-black text-white mt-1">{(d?.movieCatalogDelivered ?? 0).toLocaleString()}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{(d?.movieRecommendationsDelivered ?? 0).toLocaleString()} AI recs</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-4">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Movie Downloads</p>
            <p className="text-xl font-black text-white mt-1">{(d?.movieDownloadsDelivered ?? 0).toLocaleString()}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">Direct MP4 / streams</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-4">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Drive Saves</p>
            <p className="text-xl font-black text-emerald-400 mt-1">{drv?.completed ?? 0} / {drv?.total ?? 0}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{drv?.active ?? 0} active · {drv?.failed ?? 0} failed</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-4">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">AI Videos Rendered</p>
            <p className="text-xl font-black text-blue-400 mt-1">{auto?.completedVideos ?? 0} / {auto?.totalJobs ?? 0}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{auto?.totalRenderedMb ?? 0} MB total</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-4">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Images Proxied</p>
            <p className="text-xl font-black text-white mt-1">{(d?.imagesProxied ?? 0).toLocaleString()}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{(auto?.totalVoiceCharactersUsed ?? 0).toLocaleString()} voice chars</p>
          </div>
        </div>

        {/* News Deliveries by Category */}
        {categoryEntries.length > 0 && (
          <div className="pt-2">
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2.5">
              Articles Delivered by Category
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
              {categoryEntries.map(([cat, count]) => (
                <div
                  key={cat}
                  className="flex items-center justify-between px-3 py-2 bg-white/5 border border-white/5 rounded-xl text-xs"
                >
                  <span className="text-gray-300 font-medium truncate">{cat}</span>
                  <span className="text-white font-bold ml-2">{count.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Google Drive & AI Video Jobs + Payment Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Drive Movie Transfers */}
        <div className="bg-[#1a1a1a] rounded-3xl border border-white/5 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-5 h-5 text-emerald-400" />
              <h3 className="font-bold text-white">Google Drive Movie Deliveries</h3>
            </div>
            <span className="text-xs text-gray-400">{drv?.total ?? 0} total jobs</span>
          </div>
          {drv && drv.recentJobs.length > 0 ? (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {drv.recentJobs.map((job) => (
                <div
                  key={job.jobId}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{job.title}</p>
                    <p className="text-gray-400 text-[11px]">{job.quality.toUpperCase()} · {job.progressPercent}%</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] flex-shrink-0 ${
                      job.status === 'completed'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : job.status === 'failed'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-blue-500/20 text-blue-300'
                    }`}
                  >
                    {job.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-500 py-6 text-center">No Google Drive movie transfers recorded on this server instance yet.</p>
          )}
        </div>

        {/* Recent AI Video Automation Jobs */}
        <div className="bg-[#1a1a1a] rounded-3xl border border-white/5 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Video className="w-5 h-5 text-blue-400" />
              <h3 className="font-bold text-white">AI Video Automation Deliveries</h3>
            </div>
            <span className="text-xs text-gray-400">{auto?.totalAccounts ?? 0} creator accounts</span>
          </div>
          {auto && auto.recentJobs.length > 0 ? (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {auto.recentJobs.map((job) => (
                <div
                  key={job.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{job.title}</p>
                    <p className="text-gray-400 text-[11px] truncate">{job.category} · {job.platform}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] flex-shrink-0 ${
                      job.status === 'COMPLETED'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : job.status === 'FAILED'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {job.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-500 py-6 text-center">No AI video automation jobs generated yet.</p>
          )}
        </div>
      </div>

      {/* Ghana MoMo Transactions & Revenue */}
      <div className="bg-[#1a1a1a] rounded-3xl border border-white/5 overflow-hidden shadow-lg">
        <div className="px-6 py-4 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-yellow-400" />
            <div>
              <h3 className="font-bold text-white">Payments &amp; Revenue Records</h3>
              <p className="text-xs text-gray-400">
                Confirmed Total: GH₵ {pay?.totalGhsApproved ?? 0}.00 ({pay?.approvedCount ?? 0} approved · {pay?.pendingCount ?? 0} pending)
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 bg-green-500/15 text-green-300 rounded-full text-xs font-semibold border border-green-500/20 self-start sm:self-auto">
            Current Mode: 100% Free &amp; Open
          </span>
        </div>

        {pay && pay.recentTransactions.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#222] text-gray-400 uppercase text-[11px] font-bold">
                <tr>
                  <th className="px-6 py-3">Customer</th>
                  <th className="px-6 py-3">Network</th>
                  <th className="px-6 py-3">Amount</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Admin Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {pay.recentTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-white/5">
                    <td className="px-6 py-3">
                      <p className="text-white font-semibold">{tx.userPhone}</p>
                      <p className="text-gray-400">{tx.userEmail}</p>
                    </td>
                    <td className="px-6 py-3 uppercase text-gray-300 font-semibold">{tx.network}</td>
                    <td className="px-6 py-3 font-bold text-emerald-400">GH₵ {tx.amountGhs}.00</td>
                    <td className="px-6 py-3">
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                          tx.status === 'approved'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : tx.status === 'rejected'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-right">
                      {tx.status === 'pending' && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            disabled={txBusyId === tx.id}
                            onClick={() => handleTransactionAction(tx.id, 'approve')}
                            className="p-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 cursor-pointer"
                            title="Approve"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            disabled={txBusyId === tx.id}
                            onClick={() => handleTransactionAction(tx.id, 'reject')}
                            className="p-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 cursor-pointer"
                            title="Decline"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 py-8 text-center text-xs text-gray-500">
            No Ghana MoMo transactions recorded yet.
          </div>
        )}
      </div>

      {/* OFFLINEFLIX Provider Controls */}
      <OfflineFlixAdminPanel />

      {/* Admin AI Voice Controls */}
      <AdminVoiceSettingsPanel adminEmail={activeAdminEmail} />

      {/* Physical Promotion & Street Marketing Flyers */}
      <div className="bg-gradient-to-r from-[#0d1627] via-[#111f38] to-[#0a1322] rounded-3xl p-6 border border-blue-500/30 shadow-2xl space-y-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-yellow-500/10 blur-[90px] pointer-events-none rounded-full" />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-yellow-500/20 text-yellow-400 border border-yellow-500/30">
                <Printer className="w-5 h-5" />
              </span>
              <div>
                <h3 className="font-extrabold text-white text-lg tracking-tight">
                  Physical Promotion Posters &amp; Handout Flyers
                </h3>
                <span className="text-[10px] bg-red-600/30 text-red-300 font-bold px-2 py-0.5 rounded-full border border-red-500/40 uppercase">
                  First 1,000 Founding Readers Campaign
                </span>
              </div>
            </div>
            <p className="text-xs text-gray-300 max-w-2xl mt-1">
              Generate, customize, and print high-resolution 300-DPI A4 posters and street handouts for campuses, cafes, sports arenas, and community noticeboards with scannable QR codes linked to <strong className="text-white">globalnews.site</strong>.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto flex-shrink-0">
            <a
              href="/promo-poster-reference.png"
              download="globalnews-founding-readers-original.png"
              className="px-3.5 py-2.5 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5"
              title="Download original reference graphic file"
            >
              <Download className="w-4 h-4" />
              <span>Original PNG</span>
            </a>
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'promo' }))}
              className="px-5 py-2.5 bg-gradient-to-r from-yellow-500 to-amber-600 hover:from-yellow-400 hover:to-amber-500 text-black font-extrabold rounded-xl text-xs transition-all shadow-lg shadow-yellow-500/20 flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-black" />
              <span>Open Flyer Studio &amp; Print</span>
            </button>
          </div>
        </div>
      </div>

      {/* USERS TABLE */}
      <div className="bg-[#1a1a1a] rounded-3xl border border-white/5 overflow-hidden shadow-lg">
        <div className="px-6 py-4 border-b border-white/5 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-white">Registered Users ({users.length})</h3>
            <p className="text-xs text-gray-400">All community accounts loaded from Firestore</p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-semibold">
            <CheckCircle className="w-3.5 h-3.5" />
            Synced
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#222] text-gray-400 uppercase text-[11px] font-bold tracking-wider">
              <tr>
                <th className="px-6 py-3.5">User</th>
                <th className="px-6 py-3.5">Role</th>
                <th className="px-6 py-3.5">Access</th>
                <th className="px-6 py-3.5">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {users.map(userItem => {
                const isAdminItem = userItem.email === ADMIN_EMAIL || userItem.email === 'joshuaocansey731@gmail.com' || userItem.email === 'joshuaocansey66@gmail.com' || userItem.role === 'admin';

                return (
                  <tr key={userItem.id} className="hover:bg-white/5 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        {userItem.photoURL ? (
                          <img src={userItem.photoURL} alt="avatar" className="w-8 h-8 rounded-full" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-yellow-500/20 flex items-center justify-center text-yellow-400 font-bold border border-yellow-500/30">
                            {userItem.email?.charAt(0).toUpperCase() || 'U'}
                          </div>
                        )}
                        <div>
                          <p className="text-white font-medium">{userItem.displayName || 'User'}</p>
                          <p className="text-gray-400 flex items-center gap-1 mt-0.5 text-xs">
                            <Mail className="w-3 h-3" />
                            {userItem.email}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-4">
                      <span className={`px-2 py-1 rounded text-xs font-semibold ${
                        isAdminItem
                          ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30'
                          : 'bg-white/10 text-gray-300'
                      }`}>
                        {isAdminItem ? 'Admin' : 'Member'}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <span className="px-2.5 py-1 bg-green-500/15 text-green-300 rounded-full text-xs font-semibold border border-green-500/20">
                        Full Free Access
                      </span>
                    </td>

                    <td className="px-6 py-4 text-gray-400 text-xs">
                      {userItem.createdAt?.toDate?.()?.toLocaleDateString() || 'Recent'}
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-gray-500">
                    No users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
