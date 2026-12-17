import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { auth } from '../lib/firebase';
import {
  ShieldCheck,
  Film,
  CheckCircle2,
  XCircle,
  Ban,
  RefreshCw,
  Plus,
  AlertTriangle,
  FileJson,
  SearchCheck,
  Lock,
  Copy,
  Check,
  Link2,
} from 'lucide-react';
import { copyTextToClipboard } from '../utils/clipboard';

interface OfflineFlixMovieEntry {
  id: string;
  title: string;
  releaseYear: number | null;
  description: string;
  genre: string[];
  posterUrl: string | null;
  language: string;
  videoFormat: string;
  fileSizeBytes: number | null;
  fileLocationType: string;
  mediaSourceUrl: string;
  fileChecksum: { algorithm: string; value: string } | null;
  distributionRights: {
    rightsHolder: string;
    licenseType: 'public_domain' | 'creative_commons' | 'direct_license' | 'owned_original';
    evidenceUrlOrRef: string;
    rightsVerified: boolean;
  };
  authorizationStatus: 'pending' | 'approved' | 'rejected';
  providerAvailability: 'available' | 'disabled' | 'unavailable';
  acquisitionEligibility: {
    eligible: boolean;
    reasons: string[];
  };
  rejectionReason?: string | null;
  updatedAt: string;
}

interface ManifestStatusData {
  providerTokenConfigured: boolean;
  adminSecretConfigured: boolean;
  schemaVersion: number;
  updatedAt: string;
  counts: {
    total: number;
    eligible: number;
    approved: number;
    pending: number;
    rejected: number;
    disabled: number;
    rightsVerified: number;
  };
  manifestPreview: {
    provider: string;
    version: number;
    generatedAt: string;
    count: number;
    movies: any[];
  };
}

export default function OfflineFlixAdminPanel() {
  const [statusData, setStatusData] = useState<ManifestStatusData | null>(null);
  const [movies, setMovies] = useState<OfflineFlixMovieEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showManifestJson, setShowManifestJson] = useState(false);
  const [copiedLinkKey, setCopiedLinkKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleCopyMovieLink = async (url: string, key: string) => {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedLinkKey(key);
      setTimeout(() => {
        setCopiedLinkKey((curr) => (curr === key ? null : curr));
      }, 2500);
    }
  };

  const [formState, setFormState] = useState({
    id: '',
    title: '',
    releaseYear: '',
    description: '',
    genre: '',
    posterUrl: '',
    language: 'English',
    videoFormat: 'mp4',
    fileSizeBytes: '',
    mediaSourceUrl: '',
    fileChecksum: '',
    rightsHolder: '',
    licenseType: 'public_domain' as 'public_domain' | 'creative_commons' | 'direct_license' | 'owned_original',
    evidenceUrlOrRef: '',
    rightsVerified: false,
  });

  const getAuthHeaders = async () => {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) {
      throw new Error('Administrator Firebase session token unavailable. Please sign in again.');
    }
    return { Authorization: `Bearer ${idToken}` };
  };

  const fetchProviderData = async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const [statusRes, moviesRes] = await Promise.all([
        axios.get<ManifestStatusData>('/api/offlineflix/admin/manifest-status', { headers }),
        axios.get<{ movies: OfflineFlixMovieEntry[] }>('/api/offlineflix/admin/movies', { headers }),
      ]);
      setStatusData(statusRes.data);
      setMovies(moviesRes.data.movies || []);
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Failed to load OFFLINEFLIX provider data.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProviderData();
  }, []);

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusyId('create');
    try {
      const headers = await getAuthHeaders();
      await axios.post(
        '/api/offlineflix/admin/movies',
        {
          id: formState.id.trim() || undefined,
          title: formState.title,
          releaseYear: formState.releaseYear ? Number(formState.releaseYear) : null,
          description: formState.description,
          genre: formState.genre,
          posterUrl: formState.posterUrl || null,
          language: formState.language,
          videoFormat: formState.videoFormat,
          fileSizeBytes: formState.fileSizeBytes ? Number(formState.fileSizeBytes) : null,
          mediaSourceUrl: formState.mediaSourceUrl,
          fileChecksum: formState.fileChecksum || null,
          distributionRights: {
            rightsHolder: formState.rightsHolder,
            licenseType: formState.licenseType,
            evidenceUrlOrRef: formState.evidenceUrlOrRef,
            rightsVerified: formState.rightsVerified,
          },
        },
        { headers }
      );

      setFeedback({ type: 'success', text: 'Movie entry registered in pending review state.' });
      setShowCreateForm(false);
      setFormState({
        id: '',
        title: '',
        releaseYear: '',
        description: '',
        genre: '',
        posterUrl: '',
        language: 'English',
        videoFormat: 'mp4',
        fileSizeBytes: '',
        mediaSourceUrl: '',
        fileChecksum: '',
        rightsHolder: '',
        licenseType: 'public_domain',
        evidenceUrlOrRef: '',
        rightsVerified: false,
      });
      await fetchProviderData();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.error || err?.message || 'Failed to register movie entry.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const runMovieAction = async (
    movieId: string,
    endpoint: 'approve' | 'reject' | 'availability' | 'probe',
    body: Record<string, any> = {}
  ) => {
    setFeedback(null);
    setBusyId(movieId);
    try {
      const headers = await getAuthHeaders();
      const res = await axios.post(`/api/offlineflix/admin/movies/${encodeURIComponent(movieId)}/${endpoint}`, body, {
        headers,
      });
      if (endpoint === 'probe' && res.data?.probe) {
        setFeedback({
          type: 'success',
          text: `Source verified (${res.data.probe.httpStatus}, ${res.data.probe.contentType || 'video'}) on ${res.data.probe.finalCheckedHost}.`,
        });
      } else {
        setFeedback({ type: 'success', text: `Updated movie "${movieId}" (${endpoint}).` });
      }
      await fetchProviderData();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.error || err?.message || `Action "${endpoint}" failed.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-[#1a1a1a] rounded-3xl border border-indigo-500/25 p-6 space-y-6 shadow-xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 flex-shrink-0">
            <Film className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-extrabold text-white">OFFLINEFLIX Provider Integration</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                GET /api/offlineflix/manifest
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Manage authorized, rights-verified movies eligible for acquisition by OFFLINEFLIX. Approval never overrides missing distribution rights.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setShowManifestJson((v) => !v)}
            className="px-3.5 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-indigo-400" />
            <span>{showManifestJson ? 'Hide Manifest' : 'Manifest Preview'}</span>
          </button>
          <button
            onClick={() => setShowCreateForm((v) => !v)}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreateForm ? 'Close Form' : 'Add Movie Entry'}</span>
          </button>
          <button
            onClick={fetchProviderData}
            className="px-3 py-2 bg-white/10 hover:bg-white/15 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Provider Status Summary */}
      {statusData && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-black/30 border border-white/5 rounded-2xl p-3.5">
            <p className="text-[11px] text-gray-400 font-semibold uppercase flex items-center gap-1">
              <Lock className="w-3 h-3" /> Bearer Token
            </p>
            <p
              className={`text-sm font-black mt-1 ${
                statusData.providerTokenConfigured ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {statusData.providerTokenConfigured ? 'Configured' : 'Not Set'}
            </p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-3.5">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Eligible in Manifest</p>
            <p className="text-xl font-black text-emerald-400 mt-0.5">{statusData.counts.eligible}</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-3.5">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Total Entries</p>
            <p className="text-xl font-black text-white mt-0.5">{statusData.counts.total}</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-3.5">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Pending Review</p>
            <p className="text-xl font-black text-amber-300 mt-0.5">{statusData.counts.pending}</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-3.5">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Disabled</p>
            <p className="text-xl font-black text-gray-300 mt-0.5">{statusData.counts.disabled}</p>
          </div>
          <div className="bg-black/30 border border-white/5 rounded-2xl p-3.5">
            <p className="text-[11px] text-gray-400 font-semibold uppercase">Rejected</p>
            <p className="text-xl font-black text-red-400 mt-0.5">{statusData.counts.rejected}</p>
          </div>
        </div>
      )}

      {!statusData?.providerTokenConfigured && statusData && (
        <div className="bg-amber-500/10 border border-amber-500/25 text-amber-200 rounded-2xl p-4 text-xs">
          Set <code className="font-mono font-bold">OFFLINEFLIX_PROVIDER_TOKEN</code> in Render Environment Variables before connecting the external OFFLINEFLIX app. External requests to <code className="font-mono">/api/offlineflix/manifest</code> fail closed until this server token is configured.
        </div>
      )}

      {/* Manifest Preview */}
      {showManifestJson && statusData && (
        <div className="bg-black/50 border border-white/10 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span className="font-semibold text-white">Live Manifest Response Preview</span>
            <span>Auto R2 transfer: Disabled (Verification Required)</span>
          </div>
          <pre className="text-[11px] text-indigo-200 overflow-x-auto max-h-64 p-2 rounded-xl bg-black/40 font-mono">
            {JSON.stringify(statusData.manifestPreview, null, 2)}
          </pre>
        </div>
      )}

      {/* Register Movie Form */}
      {showCreateForm && (
        <form onSubmit={handleCreateEntry} className="bg-black/35 border border-white/10 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">Register Authorized Movie Candidate</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <input
              type="text"
              placeholder="Movie Title *"
              required
              value={formState.title}
              onChange={(e) => setFormState({ ...formState, title: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="text"
              placeholder="Unique ID (optional slug)"
              value={formState.id}
              onChange={(e) => setFormState({ ...formState, id: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="number"
              placeholder="Release Year (e.g. 1968)"
              value={formState.releaseYear}
              onChange={(e) => setFormState({ ...formState, releaseYear: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="url"
              required
              placeholder="Authorized HTTPS Media URL (.mp4/.mkv/.webm) *"
              value={formState.mediaSourceUrl}
              onChange={(e) => setFormState({ ...formState, mediaSourceUrl: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Language (e.g. English)"
              value={formState.language}
              onChange={(e) => setFormState({ ...formState, language: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="text"
              placeholder="Genres (comma-separated)"
              value={formState.genre}
              onChange={(e) => setFormState({ ...formState, genre: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="url"
              placeholder="Poster HTTPS URL"
              value={formState.posterUrl}
              onChange={(e) => setFormState({ ...formState, posterUrl: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="number"
              placeholder="File Size (bytes, optional)"
              value={formState.fileSizeBytes}
              onChange={(e) => setFormState({ ...formState, fileSizeBytes: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="text"
              placeholder="SHA-256 Checksum (64 hex chars, optional)"
              value={formState.fileChecksum}
              onChange={(e) => setFormState({ ...formState, fileChecksum: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white sm:col-span-2 lg:col-span-3"
            />
            <textarea
              placeholder="Description"
              rows={2}
              value={formState.description}
              onChange={(e) => setFormState({ ...formState, description: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white sm:col-span-2 lg:col-span-3"
            />
          </div>

          <div className="border-t border-white/10 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <select
              value={formState.licenseType}
              onChange={(e) => setFormState({ ...formState, licenseType: e.target.value as any })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            >
              <option value="public_domain">Public Domain</option>
              <option value="creative_commons">Creative Commons</option>
              <option value="direct_license">Direct Distribution License</option>
              <option value="owned_original">Owned Original Content</option>
            </select>
            <input
              type="text"
              placeholder="Rights Holder / Licensor"
              value={formState.rightsHolder}
              onChange={(e) => setFormState({ ...formState, rightsHolder: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="text"
              placeholder="License Proof URL or Document Ref"
              value={formState.evidenceUrlOrRef}
              onChange={(e) => setFormState({ ...formState, evidenceUrlOrRef: e.target.value })}
              className="bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={formState.rightsVerified}
                onChange={(e) => setFormState({ ...formState, rightsVerified: e.target.checked })}
                className="rounded"
              />
              <span>Distribution rights verified by owner</span>
            </label>
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl cursor-pointer disabled:opacity-50"
            >
              {busyId === 'create' ? 'Validating...' : 'Save as Pending Entry'}
            </button>
          </div>
        </form>
      )}

      {/* Movie Entries Table */}
      {movies.length === 0 ? (
        <div className="bg-black/25 border border-white/5 rounded-2xl p-8 text-center text-xs text-gray-400">
          No movies registered in the OFFLINEFLIX provider catalog yet. The manifest currently returns <code className="font-mono text-gray-200">"movies": []</code> until you register and approve a rights-verified entry.
        </div>
      ) : (
        <div className="space-y-3">
          {movies.map((m) => (
            <div
              key={m.id}
              className="bg-black/30 border border-white/10 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-white text-sm">{m.title}</span>
                  {m.releaseYear && <span className="text-xs text-gray-400">({m.releaseYear})</span>}
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      m.authorizationStatus === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : m.authorizationStatus === 'rejected'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {m.authorizationStatus}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      m.acquisitionEligibility.eligible
                        ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                        : 'bg-white/5 text-gray-400 border border-white/10'
                    }`}
                  >
                    {m.acquisitionEligibility.eligible ? 'Eligible for R2 Manifest' : 'Ineligible'}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-white/5 text-gray-300">
                    {m.distributionRights.rightsVerified
                      ? `Rights: ${m.distributionRights.licenseType}`
                      : 'Rights Unverified'}
                  </span>
                </div>
                <p className="text-[11px] text-gray-400 truncate">
                  ID: <span className="font-mono text-gray-300">{m.id}</span> · {m.language} · {m.videoFormat.toUpperCase()} ·{' '}
                  {m.fileSizeBytes ? `${Math.round(m.fileSizeBytes / (1024 * 1024))} MB` : 'Size pending probe'}
                </p>
                <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 pt-1">
                  <div className="flex items-center gap-1.5 flex-1 min-w-0 bg-black/50 border border-white/10 rounded-lg px-2 py-1">
                    <Link2 className="w-3 h-3 text-indigo-400 flex-shrink-0" />
                    <input
                      type="text"
                      readOnly
                      value={m.mediaSourceUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label={`Movie source link for ${m.title}`}
                      className="flex-1 min-w-0 bg-transparent text-[11px] text-gray-300 font-mono focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyMovieLink(m.mediaSourceUrl, `src-${m.id}`)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 flex-shrink-0 cursor-pointer transition-colors ${
                      copiedLinkKey === `src-${m.id}`
                        ? 'bg-emerald-600 text-white'
                        : 'bg-indigo-600/25 hover:bg-indigo-600 text-indigo-200 hover:text-white border border-indigo-500/35'
                    }`}
                  >
                    {copiedLinkKey === `src-${m.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedLinkKey === `src-${m.id}` ? 'Copied!' : 'Copy Link'}</span>
                  </button>
                </div>
                {!m.acquisitionEligibility.eligible && m.acquisitionEligibility.reasons.length > 0 && (
                  <p className="text-[11px] text-amber-300">
                    Blocked: {m.acquisitionEligibility.reasons.join(' · ')}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
                <button
                  disabled={busyId === m.id}
                  onClick={() => runMovieAction(m.id, 'probe')}
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-200 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Verify source HTTPS reachability and file size"
                >
                  <SearchCheck className="w-3.5 h-3.5 text-blue-400" />
                  <span>Probe</span>
                </button>
                <button
                  disabled={busyId === m.id}
                  onClick={() => runMovieAction(m.id, 'approve')}
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Approve</span>
                </button>
                <button
                  disabled={busyId === m.id}
                  onClick={() =>
                    runMovieAction(m.id, 'reject', {
                      reason: 'Marked unauthorized or ineligible by administrator.',
                    })
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>
                <button
                  disabled={busyId === m.id}
                  onClick={() =>
                    runMovieAction(m.id, 'availability', {
                      availability: m.providerAvailability === 'disabled' ? 'available' : 'disabled',
                    })
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Ban className="w-3.5 h-3.5 text-amber-400" />
                  <span>{m.providerAvailability === 'disabled' ? 'Enable' : 'Disable'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
