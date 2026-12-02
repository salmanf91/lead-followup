'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Building2,
  Users,
  Shield,
  RefreshCw,
  Search,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Clock,
  LogOut,
  X,
  FileSpreadsheet,
  Sparkles,
  Eye,
  ArrowRight,
  Database,
  TrendingUp,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  Link2,
  Calendar,
} from 'lucide-react';
import { getTenants, triggerTenantSync, updateTenant, deleteTenant, getSuperAdminDailyLeads } from '../../lib/api';
import { TenantRecord, AuthUser } from '../../types';
import CreateTenantModal from './CreateTenantModal';
import EditTenantModal from './EditTenantModal';
import TenantUsersModal from './TenantUsersModal';
import ChilliPagesLogo from '../common/ChilliPagesLogo';

interface Props {
  currentUser: AuthUser;
  onLogout: () => void;
  onImpersonateSuccess?: (slug: string) => void;
}

export default function SuperAdminDashboard({
  currentUser,
  onLogout,
}: Props) {
  const [tenants, setTenants] = useState<TenantRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Search
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED'>('ALL');

  // Modal dialog states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<TenantRecord | null>(null);
  const [managingUsersTenant, setManagingUsersTenant] = useState<TenantRecord | null>(null);
  const [deletingTenant, setDeletingTenant] = useState<TenantRecord | null>(null);
  const [deletingInFlight, setDeletingInFlight] = useState(false);

  // In-flight action states
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [copiedPortalId, setCopiedPortalId] = useState<string | null>(null);
  const [originUrl, setOriginUrl] = useState<string>('');

  // Admin Daily Leads Intake Analytics
  const [dailyAnalyticsTenantId, setDailyAnalyticsTenantId] = useState<string>('ALL');
  const [dailyAnalyticsDays, setDailyAnalyticsDays] = useState<number>(31);
  const [dailyAnalyticsLoading, setDailyAnalyticsLoading] = useState<boolean>(true);
  const [dailyAnalytics, setDailyAnalytics] = useState<{
    totalLeads: number;
    datedLeadsCount: number;
    unclearDateCount: number;
    series: Array<{ date: string; count: number }>;
  } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOriginUrl(window.location.origin);
    }
  }, []);

  const getPortalUrl = (slug: string) =>
    originUrl ? `${originUrl}/?tenant=${encodeURIComponent(slug)}` : `/?tenant=${encodeURIComponent(slug)}`;

  const handleCopyPortalUrl = async (tenant: TenantRecord) => {
    const url = `${window.location.origin}/?tenant=${encodeURIComponent(tenant.slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPortalId(tenant.id);
      setTimeout(() => setCopiedPortalId((prev) => (prev === tenant.id ? null : prev)), 2000);
    } catch {
      // Fallback prompt if clipboard API is unavailable
      window.prompt('Copy Client Portal URL:', url);
    }
  };

  const fetchDailyAnalytics = useCallback(async (tenantId = dailyAnalyticsTenantId, days = dailyAnalyticsDays) => {
    setDailyAnalyticsLoading(true);
    try {
      const res = await getSuperAdminDailyLeads({ tenantId, days });
      setDailyAnalytics(res);
    } catch (err) {
      console.error('Failed to fetch super admin daily leads analytics:', err);
    } finally {
      setDailyAnalyticsLoading(false);
    }
  }, [dailyAnalyticsTenantId, dailyAnalyticsDays]);

  const fetchTenants = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getTenants();
      setTenants(data);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch clients');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTenants();
  }, []);

  useEffect(() => {
    fetchDailyAnalytics(dailyAnalyticsTenantId, dailyAnalyticsDays);
  }, [fetchDailyAnalytics, dailyAnalyticsTenantId, dailyAnalyticsDays]);

  const handleSyncNow = async (tenantId: string) => {
    setSyncingId(tenantId);
    try {
      const res = await triggerTenantSync(tenantId);
      setBannerNotice(res.message || 'Google Sheet synchronization initiated successfully.');
      fetchTenants();
      fetchDailyAnalytics();
    } catch (err: any) {
      alert(`Sync failed: ${err.message}`);
    } finally {
      setSyncingId(null);
    }
  };

  const handleViewClient = (tenant: TenantRecord) => {
    const viewUrl = `${window.location.origin}/?tenant=${encodeURIComponent(tenant.slug)}`;
    window.open(viewUrl, '_blank', 'noopener,noreferrer');
  };

  const handleArchiveToggle = async (tenant: TenantRecord) => {
    const nextStatus = tenant.status === 'ARCHIVED' ? 'ACTIVE' : 'ARCHIVED';
    setArchivingId(tenant.id);
    try {
      const updated = await updateTenant(tenant.id, { status: nextStatus });
      setTenants(tenants.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
      setBannerNotice(
        nextStatus === 'ARCHIVED'
          ? `Client "${tenant.name}" archived. Switch to the "Archived" filter tab anytime to restore or permanently delete it.`
          : `Client "${tenant.name}" restored to Active status.`
      );
    } catch (err: any) {
      alert(`Failed to update client status: ${err.message}`);
    } finally {
      setArchivingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTenant) return;
    setDeletingInFlight(true);
    try {
      await deleteTenant(deletingTenant.id);
      setTenants(tenants.filter((t) => t.id !== deletingTenant.id));
      setBannerNotice(`Client "${deletingTenant.name}" and all associated data deleted permanently.`);
      setDeletingTenant(null);
      fetchDailyAnalytics();
    } catch (err: any) {
      alert(`Delete failed: ${err.message}`);
    } finally {
      setDeletingInFlight(false);
    }
  };

  // Filtered list (ALL excludes ARCHIVED so archive actually clears the active directory)
  const archivedCount = tenants.filter((t) => t.status === 'ARCHIVED').length;
  const filteredTenants = tenants.filter((t) => {
    const matchesSearch =
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.slug.toLowerCase().includes(search.toLowerCase()) ||
      (t.dashboard_title && t.dashboard_title.toLowerCase().includes(search.toLowerCase()));

    const matchesStatus =
      statusFilter === 'ALL' ? t.status !== 'ARCHIVED' : t.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // Aggregated platform stats
  const totalSchools = tenants.length;
  const activeSchools = tenants.filter((t) => t.status === 'ACTIVE').length;
  const hybridSyncSchools = tenants.filter(
    (t) => t.data_mode === 'HYBRID_SHEET' || t.data_mode === 'MICROSOFT_EXCEL'
  ).length;
  const totalUsersAcrossSchools = tenants.reduce((acc, t) => acc + (t.user_count || 0), 0);
  const totalLeadsAcrossSchools = tenants.reduce((acc, t) => acc + (t.lead_count || 0), 0);

  const activeRatio = totalSchools > 0 ? Math.round((activeSchools / totalSchools) * 100) : 0;

  return (
    <div className="min-h-screen surface-canvas text-slate-900 font-sans antialiased flex flex-col">
      {/* 1. Bespoke Header */}
      <header className="glass-panel border-b border-slate-200/80 px-4 sm:px-8 py-3.5 sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3">
            <ChilliPagesLogo height={26} className="h-6 w-auto" />
            <span className="hidden sm:inline-block w-px h-5 bg-slate-200" />
            <div className="hidden sm:block">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#10457C]">
                Lead Follow-Up Cloud
              </span>
              <span className="text-[10px] text-slate-400 font-medium block -mt-0.5">Super Admin Console</span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#F0F5FA] text-[#10457C] border border-[#10457C]/15 shadow-2xs">
            <Shield className="w-3 h-3 text-[#DA2C38]" />
            <span>Enterprise Multi-Tenant</span>
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => {
              fetchTenants();
              fetchDailyAnalytics();
            }}
            className="p-2 text-slate-500 hover:text-[#10457C] bg-white hover:bg-[#F0F5FA] border border-slate-200/80 rounded-xl transition shadow-2xs"
            title="Refresh directory"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#10457C]' : ''}`} />
          </button>

          <div className="flex items-center gap-2.5 bg-white border border-slate-200/90 px-3 py-1.5 rounded-xl shadow-2xs">
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#10457C] to-[#0A2B4E] text-white font-bold text-xs flex items-center justify-center shadow-xs">
              {currentUser.name.charAt(0)}
            </div>
            <div className="text-start hidden sm:block">
              <p className="text-xs font-bold text-slate-900 leading-tight">{currentUser.name}</p>
              <p className="text-[10px] text-[#DA2C38] font-bold leading-none uppercase tracking-wider">
                Root Super Admin
              </p>
            </div>
          </div>

          <button
            onClick={onLogout}
            className="p-2 text-slate-400 hover:text-rose-600 bg-white hover:bg-rose-50 border border-slate-200/80 rounded-xl transition shadow-2xs"
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 2. Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-8 space-y-6">
        {/* Banner Notification */}
        {bannerNotice && (
          <div className="p-4 bg-emerald-50/95 border border-emerald-200 text-emerald-900 rounded-2xl flex items-center justify-between text-xs font-semibold shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{bannerNotice}</span>
            </div>
            <button
              onClick={() => setBannerNotice(null)}
              className="text-emerald-700 hover:text-emerald-900 p-1 rounded-lg hover:bg-emerald-100/70 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Hero Card Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#071D36] via-[#10457C] to-[#0D3763] text-white p-6 sm:p-8 shadow-navy-glow border border-white/10">
          <div className="absolute inset-0 hero-grid-pattern opacity-45 pointer-events-none" />
          <div className="absolute end-0 top-0 -translate-y-16 translate-x-12 w-96 h-96 bg-[#DA2C38]/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute start-0 bottom-0 translate-y-20 -translate-x-12 w-72 h-72 bg-sky-400/15 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-[11px] font-semibold text-white/95 border border-white/15">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <Sparkles className="w-3.5 h-3.5 text-[#FF7B85]" />
                <span>Unified Multi-Tenant Lead Infrastructure</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                Client Portals & Lead Follow-Up Directory
              </h2>
              <p className="text-sky-100/80 text-xs sm:text-sm max-w-xl leading-relaxed">
                Configure white-label branding, manage follow-up teams, monitor live Google Sheets sync pipelines, and oversee client campaigns across any industry.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
              <button
                onClick={() => setIsCreateOpen(true)}
                className="group inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-white text-[#10457C] hover:bg-[#F0F5FA] font-extrabold text-xs sm:text-sm transition-all shadow-lg shadow-black/25 hover:scale-[1.02] active:scale-[0.98]"
              >
                <Plus className="w-4 h-4 text-[#DA2C38] stroke-[3]" />
                <span>Provision New Client</span>
              </button>

              <div className="inline-flex items-center justify-center gap-3 px-3.5 py-2 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 text-[11px] text-sky-100">
                <span className="flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-300" />
                  <strong className="text-white tabular-nums">{totalLeadsAcrossSchools.toLocaleString()}</strong> leads tracked
                </span>
                <span className="text-white/25">|</span>
                <span>
                  <strong className="text-white tabular-nums">{activeRatio}%</strong> active
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Metric KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {/* Card 0: Platform Total Leads */}
          <div className="bespoke-card rounded-2xl overflow-hidden transition-all duration-200 col-span-2 lg:col-span-1">
            <div className="h-1 bg-gradient-to-r from-blue-600 to-indigo-600" />
            <div className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  Total Leads
                </span>
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-200/70 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-blue-700 mt-2.5 tabular-nums tracking-tight">
                {totalLeadsAcrossSchools.toLocaleString()}
              </p>
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] text-slate-500">All client leads</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 tabular-nums">
                  {totalSchools} {totalSchools === 1 ? 'client' : 'clients'}
                </span>
              </div>
            </div>
          </div>

          {/* Card 1: Total Clients */}
          <div className="bespoke-card rounded-2xl overflow-hidden transition-all duration-200">
            <div className="h-1 bg-gradient-to-r from-[#10457C] to-sky-500" />
            <div className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Total Clients
                </span>
                <div className="w-9 h-9 rounded-xl bg-[#F0F5FA] text-[#10457C] border border-[#10457C]/10 flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums tracking-tight">{totalSchools}</p>
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] text-slate-500">Provisioned portals</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F0F5FA] text-[#10457C] tabular-nums">
                  {totalLeadsAcrossSchools} leads
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Active Portals */}
          <div className="bespoke-card rounded-2xl overflow-hidden transition-all duration-200">
            <div className="h-1 bg-gradient-to-r from-emerald-500 to-teal-400" />
            <div className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  Active Portals
                </span>
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200/70 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-emerald-700 mt-2.5 tabular-nums tracking-tight">{activeSchools}</p>
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] text-slate-500">Live workspaces</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 tabular-nums">
                  {activeRatio}% online
                </span>
              </div>
            </div>
          </div>

          {/* Card 3: Google Sheets Sync */}
          <div className="bespoke-card rounded-2xl overflow-hidden transition-all duration-200">
            <div className="h-1 bg-gradient-to-r from-sky-500 to-indigo-500" />
            <div className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-sky-700">
                  Sync Pipelines
                </span>
                <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 border border-sky-200/70 flex items-center justify-center">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-sky-700 mt-2.5 tabular-nums tracking-tight">{hybridSyncSchools}</p>
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] text-slate-500">Google Sheet bridges</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">
                  Hybrid mode
                </span>
              </div>
            </div>
          </div>

          {/* Card 4: Total Users */}
          <div className="bespoke-card rounded-2xl overflow-hidden transition-all duration-200">
            <div className="h-1 bg-gradient-to-r from-[#DA2C38] to-rose-400" />
            <div className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DA2C38]">
                  Team Accounts
                </span>
                <div className="w-9 h-9 rounded-xl bg-[#FDF2F3] text-[#DA2C38] border border-rose-200/70 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums tracking-tight">{totalUsersAcrossSchools}</p>
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] text-slate-500">Advisors & admins</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FDF2F3] text-[#DA2C38] tabular-nums">
                  {totalSchools > 0 ? (totalUsersAcrossSchools / totalSchools).toFixed(1) : '0'} / client
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 3b. Daily New Leads Analytics Card ("New leads per day" matching Client Management reference) */}
        {(() => {
          const series = dailyAnalytics?.series || [];
          const maxCount = Math.max(...series.map((d) => d.count), 1);
          const totalInScope = dailyAnalytics?.totalLeads ?? totalLeadsAcrossSchools;
          const unclearCount = dailyAnalytics?.unclearDateCount ?? 0;

          const formatShortDay = (iso: string) => {
            const d = new Date(`${iso}T00:00:00Z`);
            if (isNaN(d.getTime())) return iso;
            return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
          };

          return (
            <div className="bespoke-card rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#2563EB]" />
                      <span>New leads per day</span>
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-[#2563EB] border border-blue-200/70 tabular-nums">
                      {totalInScope.toLocaleString()} total leads
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    By the Date column. {unclearCount} {unclearCount === 1 ? 'lead' : 'leads'} with no or unclear date{' '}
                    {unclearCount === 1 ? 'is' : 'are'} left out of this chart only. Days with no new lead show as empty.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={dailyAnalyticsTenantId}
                    onChange={(e) => setDailyAnalyticsTenantId(e.target.value)}
                    className="text-xs font-semibold rounded-xl border border-slate-200 bg-slate-50/90 hover:bg-white py-1.5 px-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                    title="Filter intake chart by client"
                  >
                    <option value="ALL">All Clients ({totalLeadsAcrossSchools.toLocaleString()} leads)</option>
                    {tenants
                      .filter((t) => t.status !== 'ARCHIVED')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({(t.lead_count || 0).toLocaleString()})
                        </option>
                      ))}
                  </select>

                  <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/70 text-[11px] font-semibold">
                    {[14, 31, 60].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDailyAnalyticsDays(d)}
                        className={`px-2.5 py-1 rounded-lg transition ${
                          dailyAnalyticsDays === d
                            ? 'bg-white text-[#10457C] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-2xs">
                {dailyAnalyticsLoading ? (
                  <div className="h-44 flex items-center justify-center text-xs text-slate-400">
                    Loading daily lead counts...
                  </div>
                ) : series.length === 0 ? (
                  <div className="h-44 flex items-center justify-center text-xs text-slate-400">
                    No dated leads available for this selection yet. Total leads: {totalInScope.toLocaleString()}.
                  </div>
                ) : (
                  <div className="overflow-x-auto pb-1">
                    <div
                      className="h-44 flex items-end gap-1.5 sm:gap-2 pt-6"
                      style={{ minWidth: `${Math.max(580, series.length * 26)}px` }}
                    >
                      {series.map((bar, idx) => {
                        const heightPct = bar.count > 0 ? Math.max(8, Math.round((bar.count / maxCount) * 100)) : 0;
                        const showLabel =
                          series.length <= 18 || idx % 2 === 0 || idx === series.length - 1;
                        return (
                          <div
                            key={bar.date}
                            className="flex-1 min-w-[20px] h-full flex flex-col justify-end items-center group"
                            title={`${formatShortDay(bar.date)}: ${bar.count} lead${bar.count === 1 ? '' : 's'}`}
                          >
                            <div className="w-full flex-1 flex flex-col justify-end items-center">
                              {bar.count > 0 && (
                                <span className="text-[10px] font-bold text-slate-700 tabular-nums mb-1 leading-none">
                                  {bar.count}
                                </span>
                              )}
                              {bar.count > 0 && (
                                <div
                                  style={{ height: `${heightPct}%` }}
                                  className="w-full max-w-[22px] bg-[#2563EB] group-hover:bg-[#1D4ED8] rounded-t-md transition-all duration-200"
                                />
                              )}
                            </div>
                            <div className="w-full border-t border-slate-100 mt-1.5 pt-1 text-center">
                              <span className="text-[9px] font-medium text-slate-400 whitespace-nowrap block h-3">
                                {showLabel ? formatShortDay(bar.date) : ''}
                              </span>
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
        })()}

        {/* 4. Filter & Search Bar */}
        <div className="bespoke-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[280px]">
            {/* Search Input */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search client by name, slug or title..."
                className="w-full ps-10 pe-9 py-2.5 text-xs sm:text-sm bg-slate-50/80 border border-slate-200/90 rounded-xl focus:bg-white focus:ring-2 focus:ring-[#10457C]/15 focus:border-[#10457C] focus:outline-none transition-all"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Segmented Filter Pills */}
            <div className="flex flex-wrap items-center bg-slate-100/90 p-1 rounded-xl text-xs border border-slate-200/70">
              {(['ALL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold transition-all ${statusFilter === s
                    ? 'bg-white text-[#10457C] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  {s === 'ALL'
                    ? 'All Clients'
                    : s === 'ACTIVE'
                      ? 'Active'
                      : s === 'SUSPENDED'
                        ? 'Suspended'
                        : `Archived (${archivedCount})`}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-500 font-medium tabular-nums">
            Showing <strong className="text-slate-900">{filteredTenants.length}</strong> of{' '}
            <strong className="text-slate-900">{tenants.length}</strong> clients
          </div>
        </div>

        {/* 5. Bespoke Client Card Grid */}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-8 h-8 text-[#10457C] animate-spin" />
            <p className="text-xs font-semibold text-slate-500">Loading client directory...</p>
          </div>
        ) : error ? (
          <div className="p-8 bg-rose-50 border border-rose-200 rounded-2xl text-center text-rose-700 text-sm">
            <AlertTriangle className="w-6 h-6 mx-auto mb-2 text-rose-600" />
            <p className="font-semibold">{error}</p>
          </div>
        ) : filteredTenants.length === 0 ? (
          <div className="bespoke-card rounded-3xl p-12 text-center">
            <div className="w-16 h-16 bg-[#F0F5FA] text-[#10457C] rounded-2xl flex items-center justify-center mx-auto mb-4 border border-[#10457C]/10">
              <Building2 className="w-8 h-8" />
            </div>
            <h3 className="text-base font-bold text-slate-900">No clients found</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 leading-relaxed">
              {search
                ? 'No clients match your search query. Try clearing the filter.'
                : 'Zero clients are provisioned yet. Click "+ Provision New Client" to create your first multi-tenant client portal.'}
            </p>
            {!search && (
              <button
                onClick={() => setIsCreateOpen(true)}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-[#10457C] hover:bg-[#0A2B4E] text-white text-xs font-bold rounded-xl shadow-sm transition"
              >
                <Plus className="w-4 h-4 text-[#DA2C38]" />
                <span>Provision First Client</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {filteredTenants.map((t) => {
              const brandColor = t.primary_color || '#10457C';

              return (
                <div
                  key={t.id}
                  className="bespoke-card rounded-3xl hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between overflow-hidden group relative"
                >
                  {/* Dynamic Brand Top Accent Strip */}
                  <div className="h-1.5 w-full" style={{ backgroundColor: brandColor }} />

                  {/* Subtle Brand Corner Glow */}
                  <div
                    className="absolute top-1.5 end-0 w-40 h-40 rounded-full blur-2xl opacity-[0.07] pointer-events-none"
                    style={{ backgroundColor: brandColor }}
                  />

                  {/* Top Bar & Body of Card */}
                  <div className="p-6 space-y-5 relative">
                    {/* Header: Client Logo & Title */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        {t.logo_url ? (
                          <img
                            src={t.logo_url}
                            alt={t.name}
                            className="w-12 h-12 rounded-2xl object-contain border border-slate-200/90 bg-white p-1.5 shadow-xs shrink-0 ring-1 ring-slate-900/[0.03]"
                          />
                        ) : (
                          <div
                            className="w-12 h-12 rounded-2xl flex items-center justify-center font-extrabold text-white text-lg shrink-0 shadow-sm ring-2 ring-white"
                            style={{ backgroundColor: brandColor }}
                          >
                            {t.name.charAt(0)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="font-extrabold text-slate-900 text-base leading-tight truncate group-hover:text-[#10457C] transition-colors" title={t.name}>
                            {t.name}
                          </h3>
                          <p className="text-xs text-slate-500 truncate mt-0.5" title={t.dashboard_title}>
                            {t.dashboard_title || 'Lead Follow-Up Workspace'}
                          </p>
                          <div className="flex items-center gap-1.5 mt-1">
                            <code className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-md">
                              @{t.slug}
                            </code>
                            <span className="text-[10px] text-slate-400 flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" />
                              {t.timezone || 'UTC'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Status Badge */}
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${t.status === 'ACTIVE'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          : t.status === 'ARCHIVED'
                            ? 'bg-slate-100 text-slate-600 border border-slate-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200/80'
                          }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${t.status === 'ACTIVE'
                            ? 'bg-emerald-500 animate-pulse'
                            : t.status === 'ARCHIVED'
                              ? 'bg-slate-400'
                              : 'bg-amber-500'
                            }`}
                        />
                        {t.status}
                      </span>
                    </div>

                    {/* Unified Metric Strip */}
                    <div className="grid grid-cols-3 divide-x divide-slate-200/80 bg-slate-50/80 border border-slate-200/80 rounded-2xl py-3 text-center">
                      <div className="px-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Leads
                        </span>
                        <span className="text-lg font-extrabold text-[#10457C] tabular-nums mt-0.5 block">
                          {(t.lead_count || 0).toLocaleString()}
                        </span>
                      </div>
                      <div className="px-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Campaigns
                        </span>
                        <span className="text-lg font-extrabold text-slate-800 tabular-nums mt-0.5 block">
                          {t.campaign_count || 0}
                        </span>
                      </div>
                      <div className="px-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Team
                        </span>
                        <span className="text-lg font-extrabold text-slate-800 tabular-nums mt-0.5 block">
                          {t.user_count || 0}
                        </span>
                      </div>
                    </div>

                    {/* Shareable Client Portal Link */}
                    {(() => {
                      const portalUrl = getPortalUrl(t.slug);
                      const isCopied = copiedPortalId === t.id;
                      return (
                        <div className="bg-[#F0F5FA]/70 border border-[#10457C]/15 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Link2 className="w-3.5 h-3.5 text-[#10457C] shrink-0" />
                            <div className="min-w-0">
                              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block leading-none">
                                Client Portal Link
                              </span>
                              <a
                                href={portalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-mono text-[#10457C] hover:underline truncate block mt-0.5"
                                title={`Open ${portalUrl}`}
                              >
                                {portalUrl}
                              </a>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyPortalUrl(t)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                                isCopied
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-white text-slate-600 hover:text-[#10457C] border-slate-200/80'
                              }`}
                              title="Copy client portal link to share"
                            >
                              {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{isCopied ? 'Copied' : 'Copy'}</span>
                            </button>
                            <a
                              href={portalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1 rounded-lg bg-white text-slate-500 hover:text-[#10457C] border border-slate-200/80 transition"
                              title="Open client portal in new tab"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Integration & Health Details */}
                    <div className="space-y-2.5 pt-1 text-xs">
                      {/* Data Mode & Sync Status */}
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 font-medium flex items-center gap-1.5">
                          {t.data_mode === 'HYBRID_SHEET' ? (
                            <>
                              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Google Sheet Sync</span>
                            </>
                          ) : t.data_mode === 'MICROSOFT_EXCEL' ? (
                            <>
                              <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600" />
                              <span>Microsoft Excel Sync</span>
                            </>
                          ) : (
                            <>
                              <Database className="w-3.5 h-3.5 text-indigo-600" />
                              <span>Direct / CSV Mode</span>
                            </>
                          )}
                        </span>
                        {t.data_mode === 'HYBRID_SHEET' || t.data_mode === 'MICROSOFT_EXCEL' ? (
                          t.last_synced_at ? (
                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              {new Date(t.last_synced_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">Pending first sync</span>
                          )
                        ) : (
                          <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-2 py-0.5 rounded-full">
                            Native CRM
                          </span>
                        )}
                      </div>

                      {t.last_sync_error && (
                        <div className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5 font-medium flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
                          <span>{t.last_sync_error}</span>
                        </div>
                      )}

                      {/* Brand Color & Subscription Row */}
                      <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-3 h-3 rounded-full border border-black/10 shadow-2xs"
                            style={{ backgroundColor: brandColor }}
                          />
                          <code className="text-slate-500 font-mono text-[10px]">{brandColor}</code>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-slate-100 text-slate-700 border border-slate-200/60">
                            {t.plan_type}
                          </span>
                          {t.renewal_date && (
                            <span className="text-slate-400 text-[10px]">
                              · {new Date(t.renewal_date).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card Action Footer */}
                  <div className="px-4 py-3.5 bg-slate-50/80 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Direct Edit Settings Button */}
                      <button
                        onClick={() => setEditingTenant(t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:text-[#10457C] bg-white hover:bg-[#F0F5FA] rounded-xl border border-slate-200/80 shadow-2xs transition"
                        title="Edit client settings, sheet config & branding"
                      >
                        <Edit3 className="w-3 h-3 text-[#10457C]" />
                        <span>Edit</span>
                      </button>

                      {/* Users Management Button */}
                      <button
                        onClick={() => setManagingUsersTenant(t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:text-[#10457C] bg-white hover:bg-[#F0F5FA] rounded-xl border border-slate-200/80 shadow-2xs transition"
                        title="Manage user accounts & view passwords"
                      >
                        <Users className="w-3 h-3 text-[#10457C]" />
                        <span>Users</span>
                      </button>

                      {/* Sync Button */}
                      {(t.data_mode === 'HYBRID_SHEET' || t.data_mode === 'MICROSOFT_EXCEL') && t.status === 'ACTIVE' && (
                        <button
                          onClick={() => handleSyncNow(t.id)}
                          disabled={syncingId === t.id}
                          className="p-1.5 text-slate-600 hover:text-[#10457C] bg-white hover:bg-[#F0F5FA] rounded-xl border border-slate-200/80 transition disabled:opacity-50 shadow-2xs"
                          title={t.data_mode === 'MICROSOFT_EXCEL' ? 'Trigger immediate Excel sync' : 'Trigger immediate Google Sheet sync'}
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${syncingId === t.id ? 'animate-spin text-[#10457C]' : ''}`} />
                        </button>
                      )}

                      {/* Archive / Restore Button */}
                      <button
                        onClick={() => handleArchiveToggle(t)}
                        disabled={archivingId === t.id}
                        className="p-1.5 text-slate-500 hover:text-amber-700 bg-white hover:bg-amber-50 rounded-xl border border-slate-200/80 transition disabled:opacity-50 shadow-2xs"
                        title={t.status === 'ARCHIVED' ? 'Restore client to Active' : 'Archive client'}
                      >
                        {t.status === 'ARCHIVED' ? (
                          <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {/* Delete Client Button */}
                      <button
                        onClick={() => setDeletingTenant(t)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 bg-white hover:bg-rose-50 rounded-xl border border-slate-200/80 transition shadow-2xs"
                        title="Delete client"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* View Client Workspace Action (Opens in New Tab) */}
                    <button
                      onClick={() => handleViewClient(t)}
                      disabled={t.status !== 'ACTIVE'}
                      className="group/btn inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#10457C] hover:bg-[#0A2B4E] rounded-xl shadow-xs transition-all active:scale-95 disabled:opacity-50"
                      title="Open client workspace in a new browser tab"
                    >
                      <Eye className="w-3.5 h-3.5 text-sky-300" />
                      <span>View</span>
                      <ArrowRight className="w-3.5 h-3.5 text-sky-200 transition-transform group-hover/btn:translate-x-0.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Modals */}
      <CreateTenantModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onCreated={(newTenant) => {
          setTenants([newTenant, ...tenants]);
          setBannerNotice(`Client "${newTenant.name}" provisioned successfully!`);
        }}
      />

      {editingTenant && (
        <EditTenantModal
          tenant={editingTenant}
          isOpen={true}
          onClose={() => setEditingTenant(null)}
          onUpdated={(updated) => {
            setTenants(tenants.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
            setBannerNotice(`Client "${updated.name}" updated successfully!`);
          }}
        />
      )}

      {managingUsersTenant && (
        <TenantUsersModal
          tenant={managingUsersTenant}
          isOpen={true}
          onClose={() => setManagingUsersTenant(null)}
          onUserCountChanged={fetchTenants}
        />
      )}

      {deletingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Remove Client: {deletingTenant.name}?
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Deleting permanently removes all campaigns, leads, follow-up notes, and user logins for{' '}
                  <strong className="text-slate-700">{deletingTenant.name}</strong>. You can archive it instead to preserve historical data safely.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeletingTenant(null)}
                disabled={deletingInFlight}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Cancel
              </button>
              {deletingTenant.status !== 'ARCHIVED' && (
                <button
                  type="button"
                  onClick={async () => {
                    const target = deletingTenant;
                    setDeletingTenant(null);
                    await handleArchiveToggle(target);
                  }}
                  disabled={deletingInFlight}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl transition"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive Instead</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deletingInFlight}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingInFlight ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="py-6 text-center text-xs text-slate-400 border-t border-slate-200/90 bg-white">
        <div className="flex items-center justify-center gap-2 mb-1">
          <ChilliPagesLogo height={16} className="h-4 w-auto grayscale opacity-50 hover:grayscale-0 hover:opacity-100 transition" />
        </div>
        <span>Multi-Tenant Lead Follow-Up Platform · Powered by ChilliPages Core</span>
      </footer>
    </div>
  );
}
