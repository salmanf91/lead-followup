'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Building2,
  Users,
  Phone,
  MessageCircle,
  Calendar,
  Clock,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Flame,
  ChevronDown,
  ChevronUp,
  Layers,
  Activity,
  LogOut,
  Sparkles,
  ArrowUpRight,
  FileSpreadsheet,
  HelpCircle,
  AlertCircle,
  Hash,
  Download,
  Upload,
  Archive,
  RotateCcw,
  Eye,
  ArrowLeft,
  Edit3,
} from 'lucide-react';
import {
  getDashboardOverview,
  getLeads,
  triggerSchoolSync,
  getExportLeadsCsvUrl,
  updateCampaignStatus,
  getSuperAdminTenants,
  getSuperAdminTenantById,
} from '../../lib/api';
import { AuthUser, PublicTenantConfig, DashboardOverview, TenantRecord, LeadRecord } from '../../types';
import MasterLeadList from './MasterLeadList';
import LeadDrawer from './LeadDrawer';
import CsvImportModal from './CsvImportModal';
import CounselorManagementModal from './CounselorManagementModal';
import EditTenantModal from '../super-admin/EditTenantModal';
import TenantUsersModal from '../super-admin/TenantUsersModal';

interface Props {
  currentUser: AuthUser;
  tenantConfig: PublicTenantConfig | null;
  activeSlug: string;
  onLogout: () => void;
  onBackToAdmin?: () => void;
}

type PriorityCounterFilter =
  | 'PRIORITY'
  | 'ALL'
  | 'FOLLOWED'
  | 'REMAINING'
  | 'POSITIVE'
  | 'POSITIVE_INTERESTED'
  | 'POSITIVE_CONVERTED'
  | 'PENDING'
  | 'NEGATIVE';

const PRIORITY_FILTER_META: Record<
  PriorityCounterFilter,
  { label: string; description: string; badgeClass: string; statusParam?: string; positiveSubParam?: string }
> = {
  PRIORITY: {
    label: 'Top Priority',
    description: 'Top leads waiting for immediate follow-up',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  ALL: {
    label: 'Total Leads',
    description: 'All synced leads across selected scope',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  FOLLOWED: {
    label: 'Followed Up',
    description: 'Leads that have already been contacted or have follow-up notes',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    statusParam: 'FOLLOWED',
  },
  REMAINING: {
    label: 'Remaining',
    description: 'Uncontacted leads awaiting first follow-up',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    statusParam: 'REMAINING',
  },
  POSITIVE: {
    label: 'Positive Leads',
    description: 'All positive leads (Interested People & Converted People)',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    statusParam: 'POSITIVE',
  },
  POSITIVE_INTERESTED: {
    label: 'Interested People',
    description: 'Leads who have shown interest in admission',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    statusParam: 'POSITIVE',
    positiveSubParam: 'INTERESTED',
  },
  POSITIVE_CONVERTED: {
    label: 'Converted People',
    description: 'Leads who have successfully completed the admission process',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    statusParam: 'POSITIVE',
    positiveSubParam: 'CONVERTED',
  },
  PENDING: {
    label: 'Pending',
    description: 'Leads currently in active follow-up communication',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    statusParam: 'PENDING',
  },
  NEGATIVE: {
    label: 'Negative / Lost',
    description: 'Declined or closed leads',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    statusParam: 'NEGATIVE',
  },
};

export default function SchoolDashboard({
  currentUser,
  tenantConfig,
  activeSlug,
  onLogout,
  onBackToAdmin,
}: Props) {
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('ALL');
  const [countdown, setCountdown] = useState<number>(60);
  const [showFormulas, setShowFormulas] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Milestone 5 State: Lead Drawer & School Admin Modals
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [isCsvModalOpen, setIsCsvModalOpen] = useState<boolean>(false);
  const [isCounselorModalOpen, setIsCounselorModalOpen] = useState<boolean>(false);
  const [leadFilterStatus, setLeadFilterStatus] = useState<string>('ALL');
  const [leadFilterPositiveSubstatus, setLeadFilterPositiveSubstatus] = useState<string>('ALL');
  const [leadFilterClosedReason, setLeadFilterClosedReason] = useState<string>('ALL');
  const [refreshLeadsCounter, setRefreshLeadsCounter] = useState<number>(0);
  const [showInactiveCampaigns, setShowInactiveCampaigns] = useState<boolean>(false);
  const [togglingCampaignId, setTogglingCampaignId] = useState<string | null>(null);
  const [intakeFilter, setIntakeFilter] = useState<'TODAY' | '14D' | '1M' | '60D' | '90D' | '180D' | 'ALL'>('1M');
  const [showMoreIntakeMenu, setShowMoreIntakeMenu] = useState<boolean>(false);
  const moreIntakeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showMoreIntakeMenu) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (moreIntakeMenuRef.current && !moreIntakeMenuRef.current.contains(event.target as Node)) {
        setShowMoreIntakeMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showMoreIntakeMenu]);

  // First-row KPI counter -> Priority Leads section filter state
  const [priorityCounterFilter, setPriorityCounterFilter] = useState<PriorityCounterFilter>('PRIORITY');
  const [priorityFilteredLeads, setPriorityFilteredLeads] = useState<LeadRecord[]>([]);
  const [priorityFilterTotal, setPriorityFilterTotal] = useState<number>(0);
  const [priorityLoading, setPriorityLoading] = useState<boolean>(false);

  const handleToggleCampaignStatus = async (campaignId: string, isActive: boolean) => {
    setTogglingCampaignId(campaignId);
    try {
      const tenantId = currentUser.tenantId || tenantConfig?.id;
      const res = await updateCampaignStatus(campaignId, isActive, tenantId);
      if (res.success) {
        setToastMessage(`Campaign marked as ${isActive ? 'active' : 'inactive'}`);
        setTimeout(() => setToastMessage(null), 3000);
        if (selectedCampaignId === campaignId && !isActive) {
          setSelectedCampaignId('ALL');
        }
        await fetchData(selectedCampaignId === campaignId && !isActive ? 'ALL' : selectedCampaignId, true);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update campaign status');
    } finally {
      setTogglingCampaignId(null);
    }
  };

  const handleFilterStatus = (status: string, positiveSub = 'ALL') => {
    setLeadFilterStatus(status);
    setLeadFilterPositiveSubstatus(status === 'POSITIVE' ? positiveSub : 'ALL');
    setLeadFilterClosedReason('ALL');
    const elem = document.getElementById('section-leadlist') || document.getElementById('lead-list');
    if (elem) {
      elem.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleSelectKpiFilter = (filter: PriorityCounterFilter) => {
    setPriorityCounterFilter(filter);
    const elem = document.getElementById('section-positive');
    if (elem) {
      elem.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN' || Boolean(currentUser.name && currentUser.name.includes('(Support Impersonation)'));
  const effectiveTenantId = isSuperAdmin
    ? (tenantConfig?.id || currentUser.tenantId || undefined)
    : (currentUser.tenantId || tenantConfig?.id || undefined);

  useEffect(() => {
    if (priorityCounterFilter === 'PRIORITY') {
      setPriorityLoading(false);
      return;
    }
    let active = true;
    setPriorityLoading(true);
    const meta = PRIORITY_FILTER_META[priorityCounterFilter];
    getLeads({
      campaignId: selectedCampaignId,
      status: meta.statusParam,
      positiveSubstatus: meta.positiveSubParam,
      sortBy: 'last_updated_at',
      order: 'desc',
      page: 1,
      limit: 100,
      tenantId: effectiveTenantId,
    })
      .then((res) => {
        if (!active) return;
        setPriorityFilteredLeads(res.leads || []);
        setPriorityFilterTotal(res.total || 0);
      })
      .catch((err) => {
        console.error('Failed to filter priority leads by counter:', err);
      })
      .finally(() => {
        if (active) setPriorityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [priorityCounterFilter, selectedCampaignId, effectiveTenantId, refreshLeadsCounter]);

  // Fetch dashboard data
  const fetchData = useCallback(
    async (campaignId = selectedCampaignId, fresh = false) => {
      try {
        const overview = await getDashboardOverview(campaignId, fresh, effectiveTenantId);
        setData(overview);
      } catch (err: any) {
        console.error('Error fetching dashboard overview:', err);
      } finally {
        setLoading(false);
      }
    },
    [selectedCampaignId, effectiveTenantId]
  );

  useEffect(() => {
    fetchData(selectedCampaignId);
  }, [fetchData, selectedCampaignId]);

  // 60s Live Countdown timer for automatic re-sync / polling
  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          fetchData(selectedCampaignId, true);
          return 60;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [fetchData, selectedCampaignId]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const res = await triggerSchoolSync(effectiveTenantId);
      setToastMessage(res.message || 'Google Sheet synced successfully!');
      setCountdown(60);
      await fetchData(selectedCampaignId, true);
    } catch (err: any) {
      alert(`Sync failed: ${err.message}`);
    } finally {
      setSyncing(false);
    }
  };

  const kpis = data?.kpiCards;
  const split = data?.feedbackSplit;
  const pending = data?.pendingBreakdown;
  const positiveBreakdown = data?.positiveBreakdown;
  const funnel = data?.funnel;
  const campaigns = data?.campaigns || [];
  const priorityLeads = data?.priorityLeads || [];
  const recentActivities = data?.recentActivities || [];
  const dailyIntake = data?.dailyIntake || [];
  const syncInfo = data?.syncInfo;

  const activeCampaignName =
    selectedCampaignId === 'ALL'
      ? 'All Campaign Tabs'
      : campaigns.find((c) => c.id === selectedCampaignId)?.tabName || 'Selected Campaign';

  // Super Admin view state (Edit Settings & Users Modals)
  const [fullTenant, setFullTenant] = useState<TenantRecord | null>(null);
  const [isEditTenantOpen, setIsEditTenantOpen] = useState<boolean>(false);
  const [isTenantUsersOpen, setIsTenantUsersOpen] = useState<boolean>(false);

  const fetchFullTenant = useCallback(async () => {
    if (!isSuperAdmin) return;
    try {
      const tenantId = currentUser.tenantId || tenantConfig?.id;
      if (tenantId) {
        try {
          const tenant = await getSuperAdminTenantById(tenantId);
          if (tenant) {
            setFullTenant(tenant);
            return;
          }
        } catch {
          // fallback to list if single lookup fails
        }
      }
      const allTenants = await getSuperAdminTenants();
      const match = allTenants.find(
        (t) => (tenantId && t.id === tenantId) || t.slug.toLowerCase() === activeSlug.toLowerCase()
      );
      if (match) {
        setFullTenant(match);
      }
    } catch (err) {
      console.error('Failed to load full tenant record for super admin view:', err);
    }
  }, [isSuperAdmin, currentUser.tenantId, tenantConfig?.id, activeSlug]);

  useEffect(() => {
    if (isSuperAdmin) {
      fetchFullTenant();
    }
  }, [isSuperAdmin, fetchFullTenant]);

  const handleTenantUpdated = (updated: TenantRecord) => {
    setFullTenant(updated);
    setToastMessage(`Settings for "${updated.name}" updated successfully!`);
    setTimeout(() => setToastMessage(null), 3500);
    fetchData(selectedCampaignId, true);
  };

  const handleUserCountChanged = () => {
    fetchFullTenant();
  };

  const [activeNavTab, setActiveNavTab] = useState<'overview' | 'followups' | 'positive' | 'campaigns' | 'activity' | 'leadlist'>('overview');

  const scrollToSection = (sectionId: string, tabKey: any) => {
    setActiveNavTab(tabKey);
    const el = document.getElementById(sectionId);
    if (el) {
      const headerOffset = 135;
      const elementPosition = el.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
      window.scrollTo({
        top: Math.max(0, offsetPosition),
        behavior: 'smooth',
      });
    }
  };

  return (
    <div className="min-h-screen surface-canvas flex flex-col text-slate-900 font-sans antialiased">
      {/* 1. Combined Sticky Top Navigation Bar (Header + Pill Menu locked together) */}
      <div className="sticky top-0 z-40 glass-panel border-b border-slate-200/80 shadow-xs">
        <div className="h-1 w-full" style={{ backgroundColor: 'var(--brand-primary, #10457C)' }} />
        <header className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Client Workspace Branding */}
          <div className="flex items-center gap-3">
            {onBackToAdmin && (
              <button
                onClick={onBackToAdmin}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#10457C] bg-white hover:bg-[#F0F5FA] border border-slate-200/90 rounded-xl transition shadow-2xs active:scale-95"
                title="Return to Super Admin Console"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#10457C]" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}

            {tenantConfig?.logoUrl ? (
              <img
                src={tenantConfig.logoUrl}
                alt={tenantConfig.dashboardTitle}
                className="h-9 w-9 rounded-xl object-contain border border-slate-200/90 p-1 bg-white shadow-2xs"
              />
            ) : (
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center font-extrabold text-white text-base shadow-xs ring-2 ring-white"
                style={{ backgroundColor: 'var(--brand-primary, #10457C)' }}
              >
                {tenantConfig?.dashboardTitle?.charAt(0) || activeSlug.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                  {tenantConfig?.dashboardTitle || `${activeSlug} Workspace`}
                </h1>
                {isSuperAdmin && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-[#10457C] border border-blue-200/80">
                    <Eye className="w-3 h-3 text-[#10457C]" />
                    <span>Super Admin View</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                <span>{tenantConfig?.timezone || 'Asia/Riyadh'}</span>
                <span>·</span>
                <code className="font-mono text-slate-500">@{activeSlug}</code>
              </p>
            </div>
          </div>

          {/* Live Countdown & User Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Live 60s Pulse Pill */}
            <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-slate-200/80 text-xs font-medium text-slate-600 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>
                Live {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
              <span className="text-slate-300">|</span>
              <span className="font-mono text-[#10457C] font-bold tabular-nums">{countdown}s</span>
            </div>

            {/* Unified Super Admin Management Command Strip */}
            {isSuperAdmin && (
              <div className="flex items-center gap-1 bg-slate-100/85 border border-slate-200/80 p-1 rounded-2xl shadow-2xs">
                <button
                  onClick={() => setIsEditTenantOpen(true)}
                  disabled={!fullTenant}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:text-[#10457C] bg-white hover:bg-[#F0F5FA] rounded-xl border border-slate-200/70 shadow-2xs transition active:scale-95 disabled:opacity-50"
                  title="Edit client settings, branding & sheet config"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#10457C]" />
                  <span>Edit</span>
                </button>

                <button
                  onClick={() => setIsTenantUsersOpen(true)}
                  disabled={!fullTenant}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:text-[#10457C] bg-white hover:bg-[#F0F5FA] rounded-xl border border-slate-200/70 shadow-2xs transition active:scale-95 disabled:opacity-50"
                  title="Manage client administrators and team accounts"
                >
                  <Users className="w-3.5 h-3.5 text-[#10457C]" />
                  <span>Users ({fullTenant?.user_count ?? '...'})</span>
                </button>

                {(syncInfo?.dataMode === 'HYBRID_SHEET' || syncInfo?.dataMode === 'MICROSOFT_EXCEL') && (
                  <button
                    onClick={handleManualSync}
                    disabled={syncing}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-[#10457C] bg-white hover:bg-[#F0F5FA] rounded-xl border border-slate-200/70 shadow-2xs transition disabled:opacity-50"
                    title={syncInfo?.dataMode === 'MICROSOFT_EXCEL' ? 'Sync with Microsoft Excel immediately' : 'Sync with Google Sheet immediately'}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin text-[#10457C]' : ''}`} />
                    <span className="hidden sm:inline">{syncing ? 'Syncing...' : 'Sync Now'}</span>
                  </button>
                )}

                <button
                  onClick={() => setIsCsvModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#10457C] hover:bg-[#0A2B4E] text-white rounded-xl transition shadow-xs active:scale-95"
                  title="Import leads from CSV"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-300" />
                  <span>Import CSV</span>
                </button>
              </div>
            )}

            {/* Export CSV Button */}
            <a
              href={getExportLeadsCsvUrl(selectedCampaignId, leadFilterStatus, effectiveTenantId)}
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 rounded-xl transition shadow-2xs"
              title="Export filtered leads to CSV"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Export CSV</span>
            </a>

            {/* Team Management for Client Admin */}
            {!isSuperAdmin && currentUser.role === 'SCHOOL_ADMIN' && (
              <button
                onClick={() => setIsCounselorModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#F0F5FA] hover:bg-[#E1EDF7] text-[#10457C] rounded-xl transition shadow-2xs border border-[#10457C]/10"
                title="Manage Team Counselors"
              >
                <Users className="w-3.5 h-3.5 text-[#10457C]" />
                <span className="hidden sm:inline">Team</span>
              </button>
            )}

            {/* User Profile Pill */}
            <div className="flex items-center gap-2 bg-white border border-slate-200/90 px-2.5 py-1 rounded-xl shadow-2xs">
              <div className="w-6 h-6 rounded-lg bg-[#10457C] text-white font-bold text-xs flex items-center justify-center">
                {currentUser.name.charAt(0)}
              </div>
              <div className="text-start hidden sm:block">
                <p className="text-xs font-bold text-slate-800 leading-tight">{currentUser.name}</p>
                <p className="text-[10px] text-slate-400 font-mono leading-none">{currentUser.role}</p>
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

        {/* 1b. Horizontal Pill Navigation Bar */}
        <nav className="bg-slate-50/90 border-t border-slate-200/60 px-4 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
            {[
              { id: 'section-overview', key: 'overview', label: 'Overview' },
              { id: 'section-followups', key: 'followups', label: 'Follow-ups' },
              { id: 'section-campaigns', key: 'campaigns', label: 'Campaigns' },
              { id: 'section-positive', key: 'positive', label: 'Positive leads' },
              { id: 'section-activity', key: 'activity', label: 'Recent activity' },
              { id: 'section-leadlist', key: 'leadlist', label: 'Lead list' },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => scrollToSection(tab.id, tab.key)}
                className={`px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                  activeNavTab === tab.key
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/90 font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </nav>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Toast Alert */}
        {toastMessage && (
          <div className="p-3.5 px-4 text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl flex items-center justify-between shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{toastMessage}</span>
            </div>
            <button
              onClick={() => setToastMessage(null)}
              className="text-emerald-700 font-bold hover:text-emerald-900"
            >
              ✕
            </button>
          </div>
        )}

        {/* 2. Dynamic Campaign Tabs Bar */}
        <div className="flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-2xl border border-slate-200/90 shadow-bespoke">
          <button
            onClick={() => setSelectedCampaignId('ALL')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
              selectedCampaignId === 'ALL'
                ? 'bg-[#10457C] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            All Campaign Tabs ({kpis?.totalLeads || 0})
          </button>

          {campaigns.filter((c) => c.isActive !== false).map((camp) => (
            <button
              key={camp.id}
              onClick={() => setSelectedCampaignId(camp.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 ${
                selectedCampaignId === camp.id
                  ? 'bg-[#10457C] text-white font-bold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span>{camp.tabName}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  selectedCampaignId === camp.id
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {camp.totalLeads}
              </span>
            </button>
          ))}

          {campaigns.length === 0 && !loading && (
            <span className="text-xs text-slate-400 italic px-2">
              No campaign tabs discovered yet. Sync a Google Sheet or import leads.
            </span>
          )}
        </div>

        {/* Narrative Summary Sentence */}
        <div className="text-xs text-slate-500 px-1">
          {kpis?.totalLeads === 0 ? (
            <span>Welcome! Zero leads currently recorded. Connect a Google Sheet to begin automated intake.</span>
          ) : (
            <span>
              Showing metrics for <strong className="text-slate-800">{activeCampaignName}</strong>: <span className="tabular-nums font-semibold">{kpis?.totalLeads}</span>{' '}
              total intake rows. <strong className="text-emerald-600 tabular-nums">{kpis?.followedCount}</strong> followed up (
              <span className="tabular-nums">{kpis?.followedPercent}%</span>), and{' '}
              <strong className="text-amber-600 tabular-nums">{kpis?.remainingNotContacted}</strong> awaiting initial contact.
            </span>
          )}
        </div>

        {/* 3. Primary KPI Cards Grid */}
        <div id="section-overview" className="space-y-6 scroll-mt-36">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3.5 sm:gap-4 items-stretch">
          {/* Total Leads */}
          <button
            type="button"
            onClick={() => handleSelectKpiFilter('ALL')}
            className={`bespoke-card rounded-2xl overflow-hidden transition-all duration-200 flex flex-col justify-start items-stretch w-full text-start cursor-pointer hover:-translate-y-0.5 hover:shadow-md group ${
              priorityCounterFilter === 'ALL' ? 'ring-2 ring-slate-700 shadow-md' : ''
            }`}
            title="View all leads in Priority Leads section"
          >
            <div className="h-1 w-full shrink-0 bg-slate-700" />
            <div className="w-full p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Total Leads
                </span>
                <Users className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 transition" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1.5 tracking-tight tabular-nums">
                {kpis?.totalLeads || 0}
              </p>
              <p className="text-[10px] text-slate-400 mt-1.5 tabular-nums">
                {kpis?.uniquePeople || 0} unique · {kpis?.repeats || 0} repeats
              </p>
            </div>
          </button>

          {/* Followed Up */}
          <button
            type="button"
            onClick={() => handleSelectKpiFilter('FOLLOWED')}
            className={`bespoke-card rounded-2xl overflow-hidden transition-all duration-200 flex flex-col justify-start items-stretch w-full text-start cursor-pointer hover:-translate-y-0.5 hover:shadow-md group ${
              priorityCounterFilter === 'FOLLOWED' ? 'ring-2 ring-indigo-500 shadow-md' : ''
            }`}
            title="View followed-up leads in Priority Leads section"
          >
            <div className="h-1 w-full shrink-0 bg-indigo-500" />
            <div className="w-full p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider">
                  Followed Up
                </span>
                <Phone className="w-3.5 h-3.5 text-indigo-500" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-indigo-700 mt-1.5 tracking-tight tabular-nums">
                {kpis?.followedCount || 0}
              </p>
              <div className="mt-2 space-y-1">
                <div className="h-1 w-full bg-indigo-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, kpis?.followedPercent || 0)}%` }}
                  />
                </div>
                <p className="text-[10px] text-indigo-600/90 font-semibold tabular-nums">
                  {kpis?.followedPercent || 0}% contact rate
                </p>
              </div>
            </div>
          </button>

          {/* Remaining (Not Contacted) */}
          <button
            type="button"
            onClick={() => handleSelectKpiFilter('REMAINING')}
            className={`bespoke-card rounded-2xl overflow-hidden transition-all duration-200 flex flex-col justify-start items-stretch w-full text-start cursor-pointer hover:-translate-y-0.5 hover:shadow-md group ${
              priorityCounterFilter === 'REMAINING' ? 'ring-2 ring-amber-500 shadow-md' : ''
            }`}
            title="View remaining leads in Priority Leads section"
          >
            <div className="h-1 w-full shrink-0 bg-amber-400" />
            <div className="w-full p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">
                  Remaining
                </span>
                <Clock className="w-3.5 h-3.5 text-amber-500" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-amber-700 mt-1.5 tracking-tight tabular-nums">
                {kpis?.remainingNotContacted || 0}
              </p>
              <p className="text-[10px] text-amber-600/80 mt-1.5 font-medium">Awaiting contact</p>
            </div>
          </button>

          {/* Positive Decisions */}
          <button
            type="button"
            onClick={() => handleSelectKpiFilter('POSITIVE')}
            className={`bespoke-card rounded-2xl overflow-hidden transition-all duration-200 flex flex-col justify-start items-stretch w-full text-start cursor-pointer hover:-translate-y-0.5 hover:shadow-md group ${
              priorityCounterFilter === 'POSITIVE' ||
              priorityCounterFilter === 'POSITIVE_INTERESTED' ||
              priorityCounterFilter === 'POSITIVE_CONVERTED'
                ? 'ring-2 ring-emerald-500 shadow-md'
                : ''
            }`}
            title="View positive leads in Priority Leads section"
          >
            <div className="h-1 w-full shrink-0 bg-emerald-500" />
            <div className="w-full p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">
                  Positive
                </span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-emerald-700 mt-1.5 tracking-tight tabular-nums">
                {kpis?.positiveCount || 0}
              </p>
              <div className="mt-2 space-y-1">
                <div className="h-1 w-full bg-emerald-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, kpis?.positiveRatePercent || 0)}%` }}
                  />
                </div>
                <p className="text-[10px] text-emerald-600/90 font-semibold tabular-nums">
                  {positiveBreakdown?.interested.count ?? 0} interested · {positiveBreakdown?.converted.count ?? 0} converted
                </p>
              </div>
            </div>
          </button>

          {/* Pending In-Progress */}
          <button
            type="button"
            onClick={() => handleSelectKpiFilter('PENDING')}
            className={`bespoke-card rounded-2xl overflow-hidden transition-all duration-200 flex flex-col justify-start items-stretch w-full text-start cursor-pointer hover:-translate-y-0.5 hover:shadow-md group ${
              priorityCounterFilter === 'PENDING' ? 'ring-2 ring-sky-500 shadow-md' : ''
            }`}
            title="View pending leads in Priority Leads section"
          >
            <div className="h-1 w-full shrink-0 bg-sky-500" />
            <div className="w-full p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-sky-600 uppercase tracking-wider">
                  Pending
                </span>
                <MessageCircle className="w-3.5 h-3.5 text-sky-500" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-sky-700 mt-1.5 tracking-tight tabular-nums">
                {kpis?.pendingCount || 0}
              </p>
              <p className="text-[10px] text-sky-600/80 mt-1.5 font-medium">In communication</p>
            </div>
          </button>

          {/* Negative / Lost */}
          <button
            type="button"
            onClick={() => handleSelectKpiFilter('NEGATIVE')}
            className={`bespoke-card rounded-2xl overflow-hidden transition-all duration-200 flex flex-col justify-start items-stretch w-full text-start cursor-pointer hover:-translate-y-0.5 hover:shadow-md group ${
              priorityCounterFilter === 'NEGATIVE' ? 'ring-2 ring-rose-500 shadow-md' : ''
            }`}
            title="View negative/lost leads in Priority Leads section"
          >
            <div className="h-1 w-full shrink-0 bg-rose-500" />
            <div className="w-full p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider">
                  Negative / Lost
                </span>
                <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-rose-700 mt-1.5 tracking-tight tabular-nums">
                {kpis?.negativeCount || 0}
              </p>
              <p className="text-[10px] text-rose-600/80 mt-1.5 font-medium">Declined or closed</p>
            </div>
          </button>
        </div>

        {/* 4. Velocity & Secondary Health Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          <div className="bespoke-card rounded-2xl p-4 transition-all duration-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Reply Rate
              </span>
              <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Activity className="w-3.5 h-3.5" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">{kpis?.replyRatePercent || 0}%</p>
            <p className="text-[10px] text-slate-400 mt-0.5">Yes/No answers out of valid followed</p>
          </div>

          <div className="bespoke-card rounded-2xl p-4 transition-all duration-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Days to 1st Contact
              </span>
              <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                <Clock className="w-3.5 h-3.5" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
              {kpis?.daysToFirstContact !== null && kpis?.daysToFirstContact !== undefined
                ? `${kpis.daysToFirstContact}d`
                : '—'}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">Average intake to initial note</p>
          </div>

          <div className="bespoke-card rounded-2xl p-4 transition-all duration-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                New Leads (7d)
              </span>
              <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-emerald-700 mt-1.5 tabular-nums">{kpis?.newLeadsLast7Days || 0}</p>
            <p className="text-[10px] text-emerald-600/80 mt-0.5">Fresh leads in past week</p>
          </div>

          <div className="bespoke-card rounded-2xl p-4 transition-all duration-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">
                Going Cold (3d+)
              </span>
              <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                <Flame className="w-3.5 h-3.5" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-amber-700 mt-1.5 tabular-nums">{kpis?.goingColdAlertCount || 0}</p>
            <p className="text-[10px] text-amber-600/80 mt-0.5">Pending leads with no recent touch</p>
          </div>
        </div>

        {/* 5. Clickable Feedback Split Bar */}
        <div className="bespoke-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <span>Feedback Distribution</span>
            </h3>
            <span className="text-xs text-slate-400">Total: {kpis?.totalLeads || 0}</span>
          </div>

          {/* Visual Stacked Bar */}
          <div className="h-6 w-full rounded-xl overflow-hidden flex bg-slate-100 shadow-inner">
            {split?.positive && split.positive.percent > 0 && (
              <div
                style={{ width: `${split.positive.percent}%` }}
                onClick={() => handleFilterStatus('POSITIVE')}
                className="bg-emerald-500 hover:bg-emerald-600 cursor-pointer transition-all flex items-center justify-center text-[10px] font-bold text-white"
                title={`Positive: ${split.positive.count} (${split.positive.percent}%) — Click to filter`}
              >
                {split.positive.percent >= 8 && `${split.positive.percent}%`}
              </div>
            )}
            {split?.pending && split.pending.percent > 0 && (
              <div
                style={{ width: `${split.pending.percent}%` }}
                onClick={() => handleFilterStatus('PENDING')}
                className="bg-sky-500 hover:bg-sky-600 cursor-pointer transition-all flex items-center justify-center text-[10px] font-bold text-white"
                title={`Pending: ${split.pending.count} (${split.pending.percent}%) — Click to filter`}
              >
                {split.pending.percent >= 8 && `${split.pending.percent}%`}
              </div>
            )}
            {split?.notContacted && split.notContacted.percent > 0 && (
              <div
                style={{ width: `${split.notContacted.percent}%` }}
                onClick={() => handleFilterStatus('NOT_CONTACTED')}
                className="bg-amber-400 hover:bg-amber-500 cursor-pointer transition-all flex items-center justify-center text-[10px] font-bold text-white"
                title={`Not Contacted: ${split.notContacted.count} (${split.notContacted.percent}%) — Click to filter`}
              >
                {split.notContacted.percent >= 8 && `${split.notContacted.percent}%`}
              </div>
            )}
            {split?.negative && split.negative.percent > 0 && (
              <div
                style={{ width: `${split.negative.percent}%` }}
                onClick={() => handleFilterStatus('NEGATIVE')}
                className="bg-rose-500 hover:bg-rose-600 cursor-pointer transition-all flex items-center justify-center text-[10px] font-bold text-white"
                title={`Negative: ${split.negative.count} (${split.negative.percent}%) — Click to filter`}
              >
                {split.negative.percent >= 8 && `${split.negative.percent}%`}
              </div>
            )}
            {split?.invalidDuplicate && split.invalidDuplicate.percent > 0 && (
              <div
                style={{ width: `${split.invalidDuplicate.percent}%` }}
                onClick={() => handleFilterStatus('INVALID_DUPLICATE')}
                className="bg-purple-500 hover:bg-purple-600 cursor-pointer transition-all flex items-center justify-center text-[10px] font-bold text-white"
                title={`Invalid/Duplicate: ${split.invalidDuplicate.count} (${split.invalidDuplicate.percent}%) — Click to filter`}
              >
                {split.invalidDuplicate.percent >= 8 && `${split.invalidDuplicate.percent}%`}
              </div>
            )}
          </div>

          {/* Split Bar Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
            <button
              onClick={() => handleFilterStatus('POSITIVE')}
              className="flex items-center gap-1.5 hover:text-emerald-700 transition"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <span className="text-slate-600">Positive: {split?.positive.count || 0} ({split?.positive.percent || 0}%)</span>
            </button>
            <button
              onClick={() => handleFilterStatus('PENDING')}
              className="flex items-center gap-1.5 hover:text-sky-700 transition"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
              <span className="text-slate-600">Pending: {split?.pending.count || 0} ({split?.pending.percent || 0}%)</span>
            </button>
            <button
              onClick={() => handleFilterStatus('NOT_CONTACTED')}
              className="flex items-center gap-1.5 hover:text-amber-700 transition"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              <span className="text-slate-600">Not Contacted: {split?.notContacted.count || 0} ({split?.notContacted.percent || 0}%)</span>
            </button>
            <button
              onClick={() => handleFilterStatus('NEGATIVE')}
              className="flex items-center gap-1.5 hover:text-rose-700 transition"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              <span className="text-slate-600">Negative: {split?.negative.count || 0} ({split?.negative.percent || 0}%)</span>
            </button>
            <button
              onClick={() => handleFilterStatus('INVALID_DUPLICATE')}
              className="flex items-center gap-1.5 hover:text-purple-700 transition"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
              <span className="text-slate-600">Duplicate: {split?.invalidDuplicate.count || 0} ({split?.invalidDuplicate.percent || 0}%)</span>
            </button>
          </div>
        </div>
        </div>

        {/* 6. Follow-up Progress Grid (Matching Screenshot 4) & Pending Breakdown */}
        <div id="section-followups" className="space-y-6 scroll-mt-36">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Follow-up Progress Bars */}
          <div className="lg:col-span-7 bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <span>Follow-up progress</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  F1 covers all leads; only interested leads advance to F2 and F3.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectKpiFilter('POSITIVE')}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold transition cursor-pointer tabular-nums"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>{funnel?.positiveByStage?.totalPositive ?? kpis?.positiveCount ?? 0} positive total</span>
              </button>
            </div>

            {(() => {
              const s1Done = funnel?.stage1.completed || 0;
              const s1Wait = funnel?.stage1.openWaiting || 0;
              const s1Pos = funnel?.stage1.positiveCount ?? kpis?.positiveCount ?? 0;

              const s2Eligible = funnel?.stage2.eligible ?? s1Pos;
              const s2Done = funnel?.stage2.completed || 0;
              const s2Wait = funnel?.stage2.openWaiting || 0;
              const s2Pos = funnel?.stage2.positiveCount ?? s2Done;
              const s2Pct = s2Eligible > 0 ? Math.round((s2Done / s2Eligible) * 100) : 0;

              const s3Eligible = funnel?.stage3.eligible ?? s2Pos;
              const s3Done = funnel?.stage3.completed || 0;
              const s3Wait = funnel?.stage3.openWaiting || 0;
              const s3Pos = funnel?.stage3.positiveCount ?? s3Done;
              const s3Pct = s3Eligible > 0 ? Math.round((s3Done / s3Eligible) * 100) : 0;

              const f1OnlyPos = funnel?.positiveByStage?.f1Only ?? s2Wait;
              const f2OnlyPos = funnel?.positiveByStage?.f2 ?? s3Wait;
              const f3Pos = funnel?.positiveByStage?.f3 ?? s3Done;
              const totalPos = funnel?.positiveByStage?.totalPositive ?? f1OnlyPos + f2OnlyPos + f3Pos;

              return (
                <>
                  <div className="space-y-3.5 pt-2">
                    {/* Row 1: Leads received */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 p-2 rounded-xl hover:bg-slate-50/70 transition">
                      <div className="w-32 shrink-0">
                        <p className="text-xs font-bold text-slate-900">Leads received</p>
                        <p className="text-[11px] text-slate-400">all rows</p>
                      </div>
                      <div className="flex-1 bg-slate-100 rounded-full h-7 p-0.5 flex items-center">
                        <div
                          style={{ width: '100%' }}
                          className="h-full bg-[#10457C] text-white rounded-full flex items-center justify-end pe-3 text-xs font-bold shadow-xs transition-all"
                        >
                          {kpis?.totalLeads || 0}
                        </div>
                      </div>
                      <div className="w-56 shrink-0 text-start sm:text-end text-xs text-slate-600">
                        <strong className="text-slate-900 font-bold">100%</strong> of leads
                      </div>
                    </div>

                    {/* Row 2: Followup - 1 (All leads) */}
                    <div
                      onClick={() => handleSelectKpiFilter('FOLLOWED')}
                      className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 p-2 rounded-xl hover:bg-slate-50/70 cursor-pointer transition group"
                    >
                      <div className="w-32 shrink-0">
                        <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 transition">Followup - 1</p>
                        <p className="text-[11px] text-slate-400">all leads · 1st contact</p>
                      </div>
                      <div className="flex-1 bg-slate-100 rounded-full h-7 p-0.5 flex items-center">
                        <div
                          style={{
                            width: `${kpis?.totalLeads ? Math.max(s1Done > 0 ? 10 : 0, Math.round((s1Done / kpis.totalLeads) * 100)) : 0}%`,
                          }}
                          className="h-full bg-[#10457C] text-white rounded-full flex items-center justify-end pe-3 text-xs font-bold shadow-xs transition-all group-hover:bg-[#0A2B4E]"
                        >
                          {s1Done}
                        </div>
                      </div>
                      <div className="w-56 shrink-0 text-start sm:text-end text-xs text-slate-600 tabular-nums">
                        <strong className="text-slate-900 font-bold">
                          {kpis?.totalLeads ? Math.round((s1Done / kpis.totalLeads) * 100) : 0}%
                        </strong>{' '}
                        of leads · <span className="text-emerald-700 font-semibold">{s1Pos} positive → F2</span>
                        {s1Wait > 0 ? ` · ${s1Wait} waiting` : ''}
                      </div>
                    </div>

                    {/* Row 3: Followup - 2 (Interested from F1) */}
                    <div
                      onClick={() => handleSelectKpiFilter('POSITIVE')}
                      className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 p-2 rounded-xl hover:bg-emerald-50/40 cursor-pointer transition group"
                    >
                      <div className="w-32 shrink-0">
                        <p className="text-xs font-bold text-slate-900 group-hover:text-emerald-700 transition">Followup - 2</p>
                        <p className="text-[11px] text-emerald-700">interested from F1</p>
                      </div>
                      <div className="flex-1 bg-slate-100 rounded-full h-7 p-0.5 flex items-center">
                        <div
                          style={{
                            width: `${s2Eligible > 0 ? Math.max(s2Done > 0 ? 12 : 0, s2Pct) : 0}%`,
                          }}
                          className="h-full bg-emerald-600 text-white rounded-full flex items-center justify-end pe-3 text-xs font-bold shadow-xs transition-all group-hover:bg-emerald-700"
                        >
                          {s2Done}
                        </div>
                      </div>
                      <div className="w-56 shrink-0 text-start sm:text-end text-xs text-slate-600 tabular-nums">
                        <strong className="text-slate-900 font-bold">
                          {s2Done}/{s2Eligible}
                        </strong>{' '}
                        ({s2Pct}%) · <span className="text-emerald-700 font-semibold">{s2Pos} positive → F3</span>
                        {s2Wait > 0 ? ` · ${s2Wait} awaiting F2` : ''}
                      </div>
                    </div>

                    {/* Row 4: Followup - 3 (Interested from F2) */}
                    <div
                      onClick={() => handleSelectKpiFilter('POSITIVE')}
                      className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 p-2 rounded-xl hover:bg-teal-50/40 cursor-pointer transition group"
                    >
                      <div className="w-32 shrink-0">
                        <p className="text-xs font-bold text-slate-900 group-hover:text-teal-700 transition">Followup - 3</p>
                        <p className="text-[11px] text-teal-700">interested from F2</p>
                      </div>
                      <div className="flex-1 bg-slate-100 rounded-full h-7 p-0.5 flex items-center">
                        <div
                          style={{
                            width: `${s3Eligible > 0 ? Math.max(s3Done > 0 ? 12 : 0, s3Pct) : 0}%`,
                          }}
                          className="h-full bg-teal-600 text-white rounded-full flex items-center justify-end pe-3 text-xs font-bold shadow-xs transition-all group-hover:bg-teal-700"
                        >
                          {s3Done}
                        </div>
                      </div>
                      <div className="w-56 shrink-0 text-start sm:text-end text-xs text-slate-600 tabular-nums">
                        <strong className="text-slate-900 font-bold">
                          {s3Done}/{s3Eligible}
                        </strong>{' '}
                        ({s3Pct}%) · <span className="text-teal-700 font-semibold">{s3Pos} positive</span>
                        {s3Wait > 0 ? ` · ${s3Wait} awaiting F3` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Positive Count Breakdown by Follow-up Stage */}
                  <div className="pt-3 border-t border-slate-100">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Positive Count by Follow-up Stage
                      </span>
                      <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                        {totalPos} Positive
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectKpiFilter('POSITIVE')}
                        className="text-start p-2.5 rounded-xl bg-emerald-50/60 hover:bg-emerald-100/70 border border-emerald-200/70 transition cursor-pointer"
                      >
                        <p className="text-[10px] font-semibold text-emerald-800">F1 Only (Awaiting F2)</p>
                        <p className="text-base font-extrabold text-emerald-900 tabular-nums mt-0.5">{f1OnlyPos}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectKpiFilter('POSITIVE')}
                        className="text-start p-2.5 rounded-xl bg-emerald-50/80 hover:bg-emerald-100/80 border border-emerald-200 transition cursor-pointer"
                      >
                        <p className="text-[10px] font-semibold text-emerald-800">Reached F2 (Awaiting F3)</p>
                        <p className="text-base font-extrabold text-emerald-900 tabular-nums mt-0.5">{f2OnlyPos}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectKpiFilter('POSITIVE')}
                        className="text-start p-2.5 rounded-xl bg-teal-50/80 hover:bg-teal-100/80 border border-teal-200 transition cursor-pointer"
                      >
                        <p className="text-[10px] font-semibold text-teal-800">Reached F3</p>
                        <p className="text-base font-extrabold text-teal-900 tabular-nums mt-0.5">{f3Pos}</p>
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>

          {/* Positive & Pending Breakdowns */}
          <div className="lg:col-span-5 space-y-4">
            {/* Positive Leads Two Categories Breakdown */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Positive Leads Categories</span>
                </h3>
                <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                  {kpis?.positiveCount || 0} total
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectKpiFilter('POSITIVE_INTERESTED')}
                  className="text-start p-3 rounded-xl bg-emerald-50/70 hover:bg-emerald-100/80 border border-emerald-200/80 transition cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-900 group-hover:underline">
                      Interested People
                    </span>
                    <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                      {positiveBreakdown?.interested.count ?? 0} ({positiveBreakdown?.interested.percent ?? 0}%)
                    </span>
                  </div>
                  <p className="text-[10px] text-emerald-700/80 mt-1 leading-snug">
                    Leads who have shown interest in admission
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectKpiFilter('POSITIVE_CONVERTED')}
                  className="text-start p-3 rounded-xl bg-teal-50/70 hover:bg-teal-100/80 border border-teal-200/80 transition cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-teal-900 group-hover:underline">
                      Converted People
                    </span>
                    <span className="text-xs font-extrabold text-teal-700 tabular-nums">
                      {positiveBreakdown?.converted.count ?? 0} ({positiveBreakdown?.converted.percent ?? 0}%)
                    </span>
                  </div>
                  <p className="text-[10px] text-teal-700/80 mt-1 leading-snug">
                    Leads who have successfully completed the admission process
                  </p>
                </button>
              </div>
            </div>

            {/* Pending Sub-Status Breakdown */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-600" />
                <span>Pending Leads Reasons Breakdown</span>
              </h3>

              <div className="space-y-2.5">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/60">
                <span className="text-xs font-medium text-slate-700">Message sent, no reply</span>
                <span className="text-xs font-bold text-slate-900">
                  {pending?.msgNoReply.count || 0} ({pending?.msgNoReply.percent || 0}%)
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/60">
                <span className="text-xs font-medium text-slate-700">Called, no answer / busy</span>
                <span className="text-xs font-bold text-slate-900">
                  {pending?.calledNoAnswer.count || 0} ({pending?.calledNoAnswer.percent || 0}%)
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/60">
                <span className="text-xs font-medium text-slate-700">Answered, evaluating decision</span>
                <span className="text-xs font-bold text-slate-900">
                  {pending?.answeredNoDecision.count || 0} ({pending?.answeredNoDecision.percent || 0}%)
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/60">
                <span className="text-xs font-medium text-slate-700">Other general pending</span>
                <span className="text-xs font-bold text-slate-900">
                  {pending?.other.count || 0} ({pending?.other.percent || 0}%)
                </span>
              </div>
            </div>
            </div>
          </div>
        </div>
        </div>

        {/* 6b. Reasons for closed leads (Dynamic from Sheet / Notes) */}
        <div id="section-closed-reasons" className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4 scroll-mt-36">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Reasons for closed leads
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
                Every Negative and Invalid / duplicate lead grouped by the actual reason in your sheet or deciding follow-up note. Tap any reason to list its leads.
              </p>
            </div>
            {leadFilterClosedReason !== 'ALL' && (
              <button
                type="button"
                onClick={() => setLeadFilterClosedReason('ALL')}
                className="text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 py-1 rounded-xl transition cursor-pointer"
              >
                Clear Closed Filter
              </button>
            )}
          </div>

          {(data?.closedReasons || []).length === 0 ? (
            <div className="py-5 text-center text-xs text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              No closed (Negative or Invalid / Duplicate) leads recorded in this scope yet.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {(data?.closedReasons || []).map((item) => {
                const isActive = leadFilterClosedReason === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setLeadFilterStatus('ALL');
                      setLeadFilterPositiveSubstatus('ALL');
                      setLeadFilterClosedReason(item.key);
                      scrollToSection('section-leadlist', 'leadlist');
                    }}
                    className={`text-start rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 transition cursor-pointer ${
                      isActive
                        ? 'bg-rose-50 border-rose-300 ring-2 ring-rose-500/20 shadow-xs'
                        : 'bg-slate-50/70 hover:bg-white border-slate-200/80 hover:border-[#10457C]/40 hover:shadow-2xs'
                    }`}
                  >
                    <span className="text-xs text-slate-700 font-medium leading-snug break-words">
                      {item.label}
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums shrink-0">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 6c. Leads Count Graph (Today: campaign-wise; 14 Days / 1 Month / More: date-wise) */}
        {(() => {
          const isCampaignMode = intakeFilter === 'TODAY';
          const moreOptions: Array<{ key: '60D' | '90D' | '180D' | 'ALL'; label: string; shortLabel: string }> = [
            { key: '60D', label: 'Last 60 Days', shortLabel: '60 Days' },
            { key: '90D', label: 'Last 90 Days', shortLabel: '90 Days' },
            { key: '180D', label: 'Last 6 Months', shortLabel: '6 Months' },
            { key: 'ALL', label: 'All Time', shortLabel: 'All Time' },
          ];
          const activeMoreOption = moreOptions.find((o) => o.key === intakeFilter) || null;

          const windowDaysMap: Record<Exclude<typeof intakeFilter, 'TODAY' | 'ALL'>, number> = {
            '14D': 14,
            '1M': 31,
            '60D': 60,
            '90D': 90,
            '180D': 180,
          };

          const rawMap = new Map<string, number>();
          for (const d of dailyIntake) {
            if (d.date) rawMap.set(d.date.slice(0, 10), (rawMap.get(d.date.slice(0, 10)) || 0) + d.count);
          }
          const sortedDates = Array.from(rawMap.keys()).sort();
          const series: Array<{ date: string; count: number }> = [];
          if (!isCampaignMode && sortedDates.length > 0) {
            const minDate = new Date(`${sortedDates[0]}T00:00:00Z`);
            const endDate = new Date(`${sortedDates[sortedDates.length - 1]}T00:00:00Z`);
            let startDate = minDate;
            if (intakeFilter !== 'ALL') {
              const days = windowDaysMap[intakeFilter];
              const candidateStart = new Date(endDate);
              candidateStart.setUTCDate(candidateStart.getUTCDate() - (days - 1));
              startDate = minDate > candidateStart ? minDate : candidateStart;
            }
            const cursor = new Date(startDate);
            while (cursor <= endDate) {
              const iso = cursor.toISOString().slice(0, 10);
              series.push({ date: iso, count: rawMap.get(iso) || 0 });
              cursor.setUTCDate(cursor.getUTCDate() + 1);
            }
          }

          const campaignBars = campaigns
            .filter((c) => c.isActive !== false || (c.todayLeads || 0) > 0)
            .map((c) => ({
              id: c.id,
              name: c.tabName,
              todayLeads: c.todayLeads || 0,
              totalLeads: c.totalLeads || 0,
            }));

          const todayTotal = campaignBars.reduce((sum, c) => sum + c.todayLeads, 0);
          const rangeTotal = series.reduce((sum, d) => sum + d.count, 0);
          const maxDateCount = Math.max(...series.map((d) => d.count), 1);
          const maxCampaignCount = Math.max(...campaignBars.map((c) => c.todayLeads), 1);
          const unclearCount = data?.dailyIntakeUnclearCount ?? 0;

          const formatShortDay = (iso: string) => {
            const d = new Date(`${iso}T00:00:00Z`);
            if (isNaN(d.getTime())) return iso;
            return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
          };

          const tz = tenantConfig?.timezone || 'UTC';
          let todayLabel = 'Today';
          try {
            todayLabel = new Date().toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: tz,
            });
          } catch {
            todayLabel = new Date().toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
          }

          const labelStep =
            series.length <= 18 ? 1 : series.length <= 40 ? 2 : Math.ceil(series.length / 16);

          return (
            <div id="section-intake" className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4 scroll-mt-36">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#2563EB]" />
                      <span>Leads Count</span>
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-[#2563EB] border border-blue-200/70 tabular-nums">
                      {isCampaignMode
                        ? `${todayTotal.toLocaleString()} ${todayTotal === 1 ? 'lead' : 'leads'} today`
                        : rangeTotal !== (kpis?.totalLeads || 0)
                        ? `${rangeTotal.toLocaleString()} in range · ${(kpis?.totalLeads || 0).toLocaleString()} total`
                        : `${(kpis?.totalLeads || 0).toLocaleString()} total leads`}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {isCampaignMode ? (
                      <>
                        Campaign-wise lead counts for {todayLabel} ({tz}). Click any campaign bar to filter the dashboard.
                      </>
                    ) : (
                      <>
                        Date-wise lead counts by the Date column. {unclearCount}{' '}
                        {unclearCount === 1 ? 'lead' : 'leads'} with no or unclear date{' '}
                        {unclearCount === 1 ? 'is' : 'are'} left out of this chart only. Days with no new lead show as empty.
                      </>
                    )}
                  </p>
                </div>

                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/70 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setIntakeFilter('TODAY');
                      setShowMoreIntakeMenu(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      intakeFilter === 'TODAY'
                        ? 'bg-white text-[#10457C] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIntakeFilter('14D');
                      setShowMoreIntakeMenu(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      intakeFilter === '14D'
                        ? 'bg-white text-[#10457C] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    14 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIntakeFilter('1M');
                      setShowMoreIntakeMenu(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      intakeFilter === '1M'
                        ? 'bg-white text-[#10457C] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    1 Month
                  </button>
                  <div className="relative" ref={moreIntakeMenuRef}>
                    <button
                      type="button"
                      onClick={() => setShowMoreIntakeMenu((prev) => !prev)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition cursor-pointer ${
                        activeMoreOption
                          ? 'bg-white text-[#10457C] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>{activeMoreOption ? activeMoreOption.shortLabel : 'More'}</span>
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showMoreIntakeMenu && (
                      <div className="absolute right-0 mt-1.5 w-36 bg-white rounded-xl border border-slate-200 shadow-lg py-1 z-20">
                        {moreOptions.map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => {
                              setIntakeFilter(opt.key);
                              setShowMoreIntakeMenu(false);
                            }}
                            className={`w-full text-left px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                              intakeFilter === opt.key
                                ? 'bg-blue-50 text-[#10457C]'
                                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-slate-50/40 border border-slate-200/70 rounded-2xl p-4 sm:p-5">
                {isCampaignMode ? (
                  campaignBars.length === 0 ? (
                    <div className="h-36 flex items-center justify-center text-xs text-slate-400">
                      No active campaigns available yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto pb-1">
                      <div
                        className="h-44 flex items-end gap-2.5 sm:gap-3 pt-6"
                        style={{ minWidth: `${Math.max(480, campaignBars.length * 72)}px` }}
                      >
                        {campaignBars.map((bar) => {
                          const heightPct =
                            bar.todayLeads > 0 ? Math.max(8, Math.round((bar.todayLeads / maxCampaignCount) * 100)) : 0;
                          const isSelected = selectedCampaignId === bar.id;
                          return (
                            <button
                              key={bar.id}
                              type="button"
                              onClick={() =>
                                setSelectedCampaignId(selectedCampaignId === bar.id ? 'ALL' : bar.id)
                              }
                              className="flex-1 min-w-[60px] h-full flex flex-col justify-end items-center group cursor-pointer"
                              title={`${bar.name}: ${bar.todayLeads} lead${bar.todayLeads === 1 ? '' : 's'} today (${bar.totalLeads} total)`}
                            >
                              <div className="w-full flex-1 flex flex-col justify-end items-center">
                                <span
                                  className={`text-[10px] font-bold tabular-nums mb-1 leading-none ${
                                    bar.todayLeads > 0 ? 'text-slate-700' : 'text-slate-400'
                                  }`}
                                >
                                  {bar.todayLeads}
                                </span>
                                {bar.todayLeads > 0 && (
                                  <div
                                    style={{ height: `${heightPct}%` }}
                                    className={`w-full max-w-[34px] rounded-t-md transition-all duration-200 ${
                                      isSelected
                                        ? 'bg-[#10457C] ring-2 ring-blue-300'
                                        : 'bg-[#2563EB] group-hover:bg-[#1D4ED8]'
                                    }`}
                                  />
                                )}
                              </div>
                              <div className="w-full border-t border-slate-200/70 mt-1.5 pt-1 text-center">
                                <span
                                  className={`text-[10px] font-semibold block truncate max-w-[96px] mx-auto ${
                                    isSelected ? 'text-[#10457C] font-bold' : 'text-slate-600'
                                  }`}
                                >
                                  {bar.name}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )
                ) : series.length === 0 ? (
                  <div className="h-36 flex items-center justify-center text-xs text-slate-400">
                    No dated leads available for {activeCampaignName} yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto pb-1">
                    <div
                      className="h-44 flex items-end gap-1.5 sm:gap-2 pt-6"
                      style={{ minWidth: `${Math.max(580, series.length * 26)}px` }}
                    >
                      {series.map((bar, idx) => {
                        const heightPct = bar.count > 0 ? Math.max(8, Math.round((bar.count / maxDateCount) * 100)) : 0;
                        const showLabel = idx % labelStep === 0 || idx === series.length - 1;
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
                            <div className="w-full border-t border-slate-200/70 mt-1.5 pt-1 text-center">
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

        {/* 7. Campaign Performance Matrix */}
        <div id="section-campaigns" className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden scroll-mt-36">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-600" />
              <span>Campaign Performance Comparison Matrix</span>
            </h3>
            <div className="flex items-center gap-3">
              {campaigns.filter((c) => c.isActive === false).length > 0 && (
                <button
                  onClick={() => setShowInactiveCampaigns(!showInactiveCampaigns)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-xl border transition shadow-2xs ${
                    showInactiveCampaigns
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                  }`}
                  title="Toggle display of completed / inactive campaigns"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>
                    {showInactiveCampaigns
                      ? 'Hide Inactive'
                      : `Show Inactive (${campaigns.filter((c) => c.isActive === false).length})`}
                  </span>
                </button>
              )}
              <span className="text-xs text-slate-400">
                {selectedCampaignId === 'ALL'
                  ? `Showing ${(selectedCampaignId === 'ALL' ? campaigns : campaigns.filter((c) => c.id === selectedCampaignId)).filter((c) => showInactiveCampaigns || c.isActive !== false).length} campaigns`
                  : `Filtered to selected campaign (${campaigns.find((c) => c.id === selectedCampaignId)?.tabName || '1'})`}
              </span>
              {selectedCampaignId !== 'ALL' && (
                <button
                  onClick={() => setSelectedCampaignId('ALL')}
                  className="text-xs font-bold text-[#10457C] hover:underline"
                >
                  Show All ({campaigns.length})
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4 text-start">Campaign Tab</th>
                  <th className="py-3 px-4 text-start">Status</th>
                  <th className="py-3 px-4 text-start">Total Leads</th>
                  <th className="py-3 px-4 text-start">Followed Up</th>
                  <th className="py-3 px-4 text-start">Contact Rate</th>
                  <th className="py-3 px-4 text-start">Positive Leads</th>
                  <th className="py-3 px-4 text-start">Positive %</th>
                  <th className="py-3 px-4 text-end">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {(selectedCampaignId === 'ALL'
                  ? campaigns
                  : campaigns.filter((c) => c.id === selectedCampaignId)
                )
                  .filter((c) => showInactiveCampaigns || c.isActive !== false)
                  .map((c) => (
                  <tr
                    key={c.id}
                    className={`hover:bg-slate-50/70 transition cursor-pointer ${
                      selectedCampaignId === c.id ? 'bg-indigo-50/40 font-medium' : ''
                    } ${c.isActive === false ? 'opacity-70 bg-slate-50/40' : ''}`}
                    onClick={() => {
                      setSelectedCampaignId(c.id);
                      scrollToSection('section-leadlist', 'leadlist');
                    }}
                  >
                    <td className="py-3.5 px-4 font-semibold text-slate-900">
                      <div className="flex items-center gap-2">
                        <span>{c.tabName}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      {c.isActive !== false ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                          Inactive
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">{c.totalLeads}</td>
                    <td className="py-3.5 px-4 text-indigo-700 font-medium">{c.followedCount}</td>
                    <td className="py-3.5 px-4">{c.followedPercent}%</td>
                    <td className="py-3.5 px-4 text-emerald-700 font-semibold">{c.positiveCount}</td>
                    <td className="py-3.5 px-4">{c.positiveRatePercent}%</td>
                    <td className="py-3.5 px-4 text-end" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-2 justify-end">
                        <button
                          onClick={() => {
                            setSelectedCampaignId(c.id);
                            scrollToSection('section-leadlist', 'leadlist');
                          }}
                          className="inline-flex items-center gap-1 text-xs text-[#10457C] hover:text-[#0A2B4E] font-bold hover:underline"
                          title="View leads for this campaign tab"
                        >
                          <span>View Leads ({c.totalLeads})</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>

                        {(currentUser.role === 'SUPER_ADMIN' || currentUser.role === 'SCHOOL_ADMIN') && (
                          c.isActive !== false ? (
                            <button
                              onClick={async () => {
                                if (window.confirm(`Inactivate campaign "${c.tabName}"?\n\nThis will hide the campaign tab from counselors. All historic leads remain preserved.`)) {
                                  await handleToggleCampaignStatus(c.id, false);
                                }
                              }}
                              disabled={togglingCampaignId === c.id}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-amber-800 hover:bg-amber-50 border border-slate-200 hover:border-amber-200 rounded-lg transition disabled:opacity-50"
                              title="Inactivate / Mark Completed"
                            >
                              <Archive className="w-3 h-3 text-slate-500 hover:text-amber-600" />
                              <span>Inactivate</span>
                            </button>
                          ) : (
                            <button
                              onClick={async () => {
                                await handleToggleCampaignStatus(c.id, true);
                              }}
                              disabled={togglingCampaignId === c.id}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border border-emerald-200 rounded-lg transition disabled:opacity-50"
                              title="Reactivate campaign tab"
                            >
                              <RotateCcw className="w-3 h-3 text-emerald-600" />
                              <span>Reactivate</span>
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {(selectedCampaignId === 'ALL'
                  ? campaigns
                  : campaigns.filter((c) => c.id === selectedCampaignId)
                ).filter((c) => showInactiveCampaigns || c.isActive !== false).length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      No campaign tabs found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 8. Priority Leads to Close (WhatsApp Action Cards) */}
        {(() => {
          const activeMeta = PRIORITY_FILTER_META[priorityCounterFilter];
          const normalizedCards =
            priorityCounterFilter === 'PRIORITY'
              ? priorityLeads
              : priorityFilteredLeads.map((l) => {
                  const digits = (l.phone_normalized || l.phone_raw || '').replace(/\D/g, '');
                  return {
                    id: l.id,
                    parentName: l.parent_name,
                    phoneRaw: l.phone_raw,
                    phoneNormalized: l.phone_normalized,
                    grade: l.grade,
                    feedbackStatus: l.feedback_status,
                    pendingSubstatus: l.pending_substatus,
                    positiveSubstatus: l.positive_substatus,
                    campaignName: l.campaign_tab,
                    leadDate: l.lead_date,
                    lastUpdatedAt: l.last_updated_at,
                    whatsAppUrl: digits.length >= 7 ? `https://wa.me/${digits}` : null,
                  };
                });

          const totalCount =
            priorityCounterFilter === 'PRIORITY' ? priorityLeads.length : priorityFilterTotal;

          const getPriorityBadgeStyle = (status: string) => {
            switch (status) {
              case 'POSITIVE':
                return 'bg-emerald-100 text-emerald-800';
              case 'PENDING':
                return 'bg-sky-100 text-sky-800';
              case 'NOT_CONTACTED':
                return 'bg-amber-100 text-amber-800';
              case 'NEGATIVE':
                return 'bg-rose-100 text-rose-800';
              default:
                return 'bg-slate-200 text-slate-700';
            }
          };

          return (
            <div id="section-positive" className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4 scroll-mt-36">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                    <Flame className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Priority Leads for Follow-Up</span>
                    {priorityCounterFilter !== 'PRIORITY' && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border normal-case ${activeMeta.badgeClass}`}>
                        {activeMeta.label}
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {activeMeta.description}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  {priorityCounterFilter !== 'PRIORITY' && (
                    <button
                      type="button"
                      onClick={() => setPriorityCounterFilter('PRIORITY')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Show Top Priority
                    </button>
                  )}
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {priorityLoading
                      ? 'Loading...'
                      : priorityCounterFilter === 'PRIORITY'
                      ? `${normalizedCards.length} prioritized`
                      : totalCount > normalizedCards.length
                      ? `Showing ${normalizedCards.length} of ${totalCount} leads`
                      : `${normalizedCards.length} lead${normalizedCards.length === 1 ? '' : 's'}`}
                  </span>
                </div>
              </div>

              {/* Always-visible quick filter bar inside Priority Leads section */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                {[
                  { filter: 'PRIORITY' as PriorityCounterFilter, label: `Top Priority (${priorityLeads.length})` },
                  { filter: 'ALL' as PriorityCounterFilter, label: `All Leads (${kpis?.totalLeads ?? 0})` },
                  { filter: 'FOLLOWED' as PriorityCounterFilter, label: `Followed Up (${kpis?.followedCount ?? 0})` },
                  { filter: 'REMAINING' as PriorityCounterFilter, label: `Remaining (${kpis?.remainingNotContacted ?? 0})` },
                  { filter: 'POSITIVE' as PriorityCounterFilter, label: `All Positive (${kpis?.positiveCount ?? 0})`, isPositive: true },
                  { filter: 'POSITIVE_INTERESTED' as PriorityCounterFilter, label: `Interested People (${positiveBreakdown?.interested.count ?? 0})`, isPositive: true },
                  { filter: 'POSITIVE_CONVERTED' as PriorityCounterFilter, label: `Converted People (${positiveBreakdown?.converted.count ?? 0})`, isPositive: true },
                  { filter: 'PENDING' as PriorityCounterFilter, label: `Pending (${kpis?.pendingCount ?? 0})` },
                  { filter: 'NEGATIVE' as PriorityCounterFilter, label: `Negative / Lost (${kpis?.negativeCount ?? 0})` },
                ].map((pill) => {
                  const active = priorityCounterFilter === pill.filter;
                  return (
                    <button
                      key={pill.filter}
                      type="button"
                      onClick={() => setPriorityCounterFilter(pill.filter)}
                      className={`px-3 py-1 rounded-xl text-[11px] font-semibold transition cursor-pointer ${
                        active
                          ? pill.isPositive
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'bg-[#10457C] text-white shadow-xs'
                          : pill.isPositive
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/80'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>

              {priorityLoading ? (
                <div className="py-10 text-center text-slate-400 text-xs">
                  Loading {activeMeta.label.toLowerCase()} leads...
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {normalizedCards.map((lead) => (
                    <div
                      key={lead.id}
                      onClick={() => setSelectedLeadId(lead.id)}
                      className="bg-slate-50/70 border border-slate-200/70 rounded-2xl p-4 flex flex-col justify-between hover:border-indigo-300 hover:shadow-xs transition cursor-pointer group"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-bold text-slate-900 truncate group-hover:text-indigo-600 transition" dir="auto">
                            {lead.parentName}
                          </h4>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                              lead.feedbackStatus === 'POSITIVE' && lead.positiveSubstatus === 'CONVERTED'
                                ? 'bg-teal-100 text-teal-800'
                                : getPriorityBadgeStyle(lead.feedbackStatus)
                            }`}
                          >
                            {lead.feedbackStatus === 'POSITIVE'
                              ? lead.positiveSubstatus === 'CONVERTED'
                                ? 'CONVERTED'
                                : 'INTERESTED'
                              : lead.feedbackStatus.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {lead.campaignName} {lead.grade ? `· ${lead.grade}` : ''}
                        </p>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-200/60 flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
                        {lead.whatsAppUrl ? (
                          <a
                            href={lead.whatsAppUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-xs transition"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400">No phone</span>
                        )}
                        {lead.phoneRaw && (
                          <span className="text-[11px] font-mono text-slate-500">{lead.phoneRaw}</span>
                        )}
                      </div>
                    </div>
                  ))}

                  {normalizedCards.length === 0 && (
                    <div className="col-span-full py-8 text-center text-slate-400 text-xs">
                      {priorityCounterFilter === 'PRIORITY'
                        ? 'Zero priority leads requiring follow-up. All leads have been contacted!'
                        : `No leads found in "${activeMeta.label}" for the selected campaign scope.`}
                    </div>
                  )}
                </div>
              )}

              {priorityCounterFilter !== 'PRIORITY' && totalCount > normalizedCards.length && (
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleFilterStatus(activeMeta.statusParam || 'ALL', activeMeta.positiveSubParam || 'ALL')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                  >
                    <span>View all {totalCount} leads in Master Lead Directory</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* 9. Recent Follow-Up Activity & Counselor Notes Stream (Replaces legacy intake trend) */}
        <div id="section-activity" className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4 scroll-mt-36">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#10457C]" />
                <span>Recent Follow-Up Activity & Counselor Notes</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Live stream of counselor touches, logged follow-up calls, and interaction notes
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200/60 font-medium">
              {recentActivities.length} recent {recentActivities.length === 1 ? 'touch' : 'touches'}
            </span>
          </div>

          {recentActivities.length === 0 ? (
            <div className="py-8 text-center text-slate-400 text-xs flex flex-col items-center justify-center gap-2">
              <MessageCircle className="w-8 h-8 text-slate-300" />
              <p className="font-semibold text-slate-600">No counselor follow-up notes logged yet.</p>
              <p className="text-[11px] text-slate-400">
                Notes logged during calls or imported from sheets will stream here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {recentActivities.map((act) => {
                const stageColor =
                  act.stage === 1
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : act.stage === 2
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : act.stage === 3
                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                    : 'bg-slate-50 text-slate-700 border-slate-200';

                const statusColor =
                  act.feedbackStatus === 'POSITIVE'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : act.feedbackStatus === 'PENDING'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : act.feedbackStatus === 'NEGATIVE'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200';

                return (
                  <div
                    key={act.id}
                    className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-[#10457C]/40 hover:shadow-xs transition flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <button
                          onClick={() => setSelectedLeadId(act.leadId)}
                          className="font-bold text-xs text-slate-900 hover:text-[#10457C] hover:underline text-start"
                        >
                          {act.leadName}
                        </button>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5">
                          <span>{act.campaignName}</span>
                          {act.leadGrade && (
                            <>
                              <span>·</span>
                              <span>{act.leadGrade}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${stageColor}`}>
                          {act.stage > 0 ? `Follow-up ${act.stage}` : 'Initial Note'}
                        </span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusColor}`}>
                          {act.feedbackStatus}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200/60 leading-relaxed font-sans">
                      "{act.noteText}"
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <Users className="w-3 h-3 text-slate-400" />
                        <span className="font-medium text-slate-600">{act.authorName}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span>
                          {new Date(act.notedAt).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <button
                          onClick={() => setSelectedLeadId(act.leadId)}
                          className="text-[11px] font-semibold text-[#10457C] hover:underline"
                        >
                          View Lead →
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 10. Master Lead Directory & Interactive Table */}
        <div id="section-leadlist" className="scroll-mt-36">
          <MasterLeadList
            selectedCampaignId={selectedCampaignId}
            selectedStatus={leadFilterStatus}
            selectedPositiveSubstatus={leadFilterPositiveSubstatus}
            selectedClosedReason={leadFilterClosedReason}
            onClearClosedReason={() => setLeadFilterClosedReason('ALL')}
            tenantId={effectiveTenantId}
            isSuperAdmin={isSuperAdmin}
            onSelectLead={(id) => setSelectedLeadId(id)}
            onOpenCsvImport={isSuperAdmin ? () => setIsCsvModalOpen(true) : undefined}
            refreshTrigger={refreshLeadsCounter}
          />
        </div>

        {/* 11. Collapsible Formula Accordion */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <button
            onClick={() => setShowFormulas(!showFormulas)}
            className="w-full p-4 text-start flex items-center justify-between text-xs font-semibold text-slate-600 hover:text-slate-900 transition"
          >
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-slate-400" />
              <span>How the numbers are worked out (KPI Formulas)</span>
            </div>
            {showFormulas ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showFormulas && (
            <div className="p-5 border-t border-slate-100 bg-slate-50/50 space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                <strong>Followed Up %:</strong> Followed leads divided by Total Leads × 100.
              </p>
              <p>
                <strong>Positive Rate %:</strong> Positive leads divided by clear Yes/No decisions (Positive + Negative) × 100.
              </p>
              <p>
                <strong>Reply Rate %:</strong> Clear decisions (Positive + Negative) divided by Valid Followed Leads (excluding duplicates) × 100.
              </p>
              <p>
                <strong>Going Cold Alert:</strong> Leads in Positive or Pending state whose status or notes have not been updated in 3 or more days.
              </p>
            </div>
          )}
        </div>
      </main>

      {/* Slide-Over Follow-Up Lead Drawer */}
      <LeadDrawer
        leadId={selectedLeadId}
        tenantId={effectiveTenantId}
        isSuperAdmin={isSuperAdmin}
        existingClosedReasons={(data?.closedReasons || []).map((r) => r.label)}
        onClose={() => setSelectedLeadId(null)}
        onLeadUpdated={() => {
          fetchData(selectedCampaignId, true);
          setRefreshLeadsCounter((c) => c + 1);
        }}
      />

      {/* Bulk CSV Import Modal */}
      <CsvImportModal
        isOpen={isCsvModalOpen}
        tenantId={effectiveTenantId}
        onClose={() => setIsCsvModalOpen(false)}
        onSuccess={() => {
          fetchData(selectedCampaignId, true);
          setRefreshLeadsCounter((c) => c + 1);
        }}
      />

      {/* Counselor Team Management Modal */}
      <CounselorManagementModal
        isOpen={isCounselorModalOpen}
        tenantId={effectiveTenantId}
        onClose={() => setIsCounselorModalOpen(false)}
      />

      {/* Super Admin: Edit Tenant Settings Modal */}
      {isSuperAdmin && fullTenant && (
        <EditTenantModal
          tenant={fullTenant}
          isOpen={isEditTenantOpen}
          onClose={() => setIsEditTenantOpen(false)}
          onUpdated={handleTenantUpdated}
        />
      )}

      {/* Super Admin: Tenant Users Management Modal */}
      {isSuperAdmin && fullTenant && (
        <TenantUsersModal
          tenant={fullTenant}
          isOpen={isTenantUsersOpen}
          onClose={() => setIsTenantUsersOpen(false)}
          onUserCountChanged={handleUserCountChanged}
        />
      )}

      <footer className="py-6 text-center text-xs text-slate-400 border-t border-slate-200/80 bg-white/80">
        {tenantConfig?.dashboardTitle || 'Client Workspace'} · Powered by Multi-Tenant Lead Follow-Up Engine
      </footer>
    </div>
  );
}
