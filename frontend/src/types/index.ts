export type UserRole = 'SUPER_ADMIN' | 'SCHOOL_ADMIN' | 'COUNSELOR';
export type TenantStatus = 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
export type PlanType = 'ONE_TIME' | 'ANNUAL';
export type TenantDataMode = 'HYBRID_SHEET' | 'MICROSOFT_EXCEL' | 'NATIVE_ONLY';

export interface ExcelConfig {
  shareUrl?: string | null;
  driveId?: string | null;
  itemId?: string | null;
  userEmail?: string | null;
  filePath?: string | null;
  msTenantId?: string | null;
  msClientId?: string | null;
  msClientSecret?: string | null;
  msRedirectUri?: string | null;
  msRefreshToken?: string | null;
  clearRefreshToken?: boolean;
  hasClientSecret?: boolean;
  hasRefreshToken?: boolean;
  connectedEmail?: string | null;
  connectedAt?: string | null;
}
export type ClosedReason = string;

export interface PublicTenantConfig {
  id?: string;
  isAdmin?: boolean;
  slug?: string;
  dashboardTitle: string;
  logoUrl?: string | null;
  primaryColor?: string;
  timezone?: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenantId: string | null;
}

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  primary_color: string;
  dashboard_title: string;
  timezone: string;
  data_mode: TenantDataMode;
  google_sheet_id: string | null;
  excel_config?: ExcelConfig | null;
  enable_sheet_writeback: boolean;
  keyword_rules: Record<string, any>;
  status: TenantStatus;
  plan_type: PlanType;
  renewal_date: string | null;
  admin_notes: string | null;
  last_synced_at: string | null;
  last_sync_error: string | null;
  created_at: string;
  user_count?: number;
  campaign_count?: number;
  lead_count?: number;
}

export interface TenantUser {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: 'SCHOOL_ADMIN' | 'COUNSELOR';
  is_active: boolean;
  created_at: string;
  visible_password?: string | null;
}

export interface DashboardOverview {
  kpiCards: {
    totalLeads: number;
    uniquePeople: number;
    repeats: number;
    followedCount: number;
    followedPercent: number;
    remainingNotContacted: number;
    positiveCount: number;
    positiveRatePercent: number;
    negativeCount: number;
    pendingCount: number;
    replyRatePercent: number;
    daysToFirstContact: number | null;
    newLeadsLast7Days: number;
    goingColdAlertCount: number;
  };
  feedbackSplit: {
    positive: { count: number; percent: number };
    pending: { count: number; percent: number };
    negative: { count: number; percent: number };
    notContacted: { count: number; percent: number };
    invalidDuplicate: { count: number; percent: number };
  };
  pendingBreakdown: {
    msgNoReply: { count: number; percent: number };
    calledNoAnswer: { count: number; percent: number };
    answeredNoDecision: { count: number; percent: number };
    other: { count: number; percent: number };
  };
  positiveBreakdown?: {
    interested: { count: number; percent: number };
    converted: { count: number; percent: number };
  };
  closedReasons?: Array<{
    key: ClosedReason;
    label: string;
    count: number;
  }>;
  funnel: {
    stage1: { completed: number; openWaiting: number; eligible?: number; positiveCount?: number };
    stage2: { completed: number; openWaiting: number; eligible?: number; positiveCount?: number };
    stage3: { completed: number; openWaiting: number; eligible?: number; positiveCount?: number };
    positiveByStage?: {
      f1Only: number;
      f2: number;
      f3: number;
      totalPositive: number;
    };
  };
  campaigns: Array<{
    id: string;
    tabName: string;
    displayOrder: number;
    isActive?: boolean;
    totalLeads: number;
    todayLeads?: number;
    followedCount: number;
    followedPercent: number;
    positiveCount: number;
    positiveRatePercent: number;
  }>;
  dailyIntake: Array<{
    date: string;
    count: number;
  }>;
  dailyIntakeUnclearCount?: number;
  priorityLeads: Array<{
    id: string;
    parentName: string;
    phoneRaw: string | null;
    phoneNormalized: string | null;
    grade: string | null;
    feedbackStatus: string;
    pendingSubstatus: string | null;
    positiveSubstatus?: 'INTERESTED' | 'CONVERTED' | null;
    campaignName: string;
    leadDate: string | null;
    lastUpdatedAt: string;
    whatsAppUrl: string | null;
  }>;
  recentActivities?: Array<{
    id: string;
    leadId: string;
    leadName: string;
    leadGrade: string | null;
    feedbackStatus: string;
    campaignName: string;
    authorName: string;
    stage: number;
    noteText: string;
    source: string;
    notedAt: string;
  }>;
  syncInfo: {
    lastSyncedAt: string | null;
    lastSyncError: string | null;
    dataMode: string;
    googleSheetId: string | null;
  };
}

export interface LeadNote {
  id: string;
  stage: number;
  note_text: string;
  counselor_tag?: string | null;
  source: 'GOOGLE_SHEET' | 'WEB_APP';
  noted_at: string;
}

export interface LeadRecord {
  id: string;
  tenant_id: string;
  campaign_id: string;
  campaign_tab: string;
  parent_name: string;
  phone_raw: string | null;
  phone_normalized: string | null;
  grade: string | null;
  custom_fields?: Record<string, string> | null;
  feedback_status: 'POSITIVE' | 'PENDING' | 'NEGATIVE' | 'NOT_CONTACTED' | 'INVALID_DUPLICATE';
  pending_substatus: 'MSG_NO_REPLY' | 'CALLED_NO_ANSWER' | 'ANSWERED_NO_DECISION' | 'OTHER' | null;
  positive_substatus?: 'INTERESTED' | 'CONVERTED' | null;
  closed_reason?: ClosedReason | null;
  is_duplicate: boolean;
  lead_date: string | null;
  first_contact_at: string | null;
  last_updated_at: string;
  status_updated_by_app: boolean;
  notes_count: number;
  latest_note?: LeadNote | null;
}

export interface LeadsListResponse {
  leads: LeadRecord[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
}

