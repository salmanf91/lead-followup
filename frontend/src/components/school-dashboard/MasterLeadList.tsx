'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { LeadRecord, LeadsListResponse, CLOSED_REASON_LABELS } from '../../types';
import { getLeads, getLeadFilters } from '../../lib/api';

interface MasterLeadListProps {
  selectedCampaignId?: string;
  selectedStatus?: string;
  selectedPositiveSubstatus?: string;
  selectedClosedReason?: string;
  onClearClosedReason?: () => void;
  tenantId?: string;
  isSuperAdmin?: boolean;
  onSelectLead: (leadId: string) => void;
  onOpenCsvImport?: () => void;
  refreshTrigger?: number;
}

export function formatGrade(raw?: string | null): string {
  if (!raw) return 'General';
  let cleaned = raw
    .replace(/\uFFFD/g, '-')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/(\d+)\?+(\d+)/g, '$1-$2')
    .replace(/^grade_/i, 'Grade ')
    .replace(/_/g, ' ')
    .replace(/\s*-\s*/g, ' - ')
    .trim();

  if (/^kg$/i.test(cleaned)) return 'KG';
  if (/^kg\s*(\d+)$/i.test(cleaned)) return cleaned.toUpperCase();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

const HIDDEN_TABLE_CUSTOM_KEYS = new Set([
  'ad name',
  'adset name',
  'campaign name',
  'form name',
  'inbox url',
  'lead status',
  'grade',
]);

function formatCustomValue(val?: string | null): string {
  if (!val) return '—';
  const cleaned = val.replace(/_/g, ' ').trim();
  if (!cleaned) return '—';
  return cleaned;
}

function formatShortHeader(key: string): string {
  if (key.length <= 24) return key;
  const cleaned = key
    .replace(/^which\s+/i, '')
    .replace(/^when\s+would\s+you\s+like\s+to\s+/i, '')
    .replace(/\s+are\s+you\s+(applying|enquiring\s+about)\s+for.*/i, '')
    .replace(/\?$/, '')
    .trim();
  if (cleaned.length > 26) {
    return `${cleaned.slice(0, 24)}…`;
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export default function MasterLeadList({
  selectedCampaignId,
  selectedStatus: initialStatus = 'ALL',
  selectedPositiveSubstatus: initialPositiveSubstatus = 'ALL',
  selectedClosedReason: initialClosedReason = 'ALL',
  onClearClosedReason,
  tenantId,
  isSuperAdmin = false,
  onSelectLead,
  onOpenCsvImport,
  refreshTrigger = 0,
}: MasterLeadListProps) {
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [limit] = useState<number>(20);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [availableGrades, setAvailableGrades] = useState<string[]>([]);

  // Filters State
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [positiveSubstatusFilter, setPositiveSubstatusFilter] = useState<string>(initialPositiveSubstatus);
  const [closedReasonFilter, setClosedReasonFilter] = useState<string>(initialClosedReason);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');
  const [coldOnly, setColdOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<string>('lead_date');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');

  // Reset grade filter when switching campaign tabs
  useEffect(() => {
    setGradeFilter('ALL');
    setPage(1);
  }, [selectedCampaignId]);

  // Fetch dynamic segment/grade filter options for this tab/tenant
  useEffect(() => {
    let active = true;
    getLeadFilters({ campaignId: selectedCampaignId, tenantId })
      .then((res) => {
        if (active) setAvailableGrades(res.grades || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedCampaignId, tenantId, refreshTrigger]);

  // Update status filter when parent prop changes (e.g. user clicked a segment or closed reason card)
  useEffect(() => {
    if (initialStatus) {
      setStatusFilter(initialStatus);
      setPositiveSubstatusFilter(initialStatus === 'POSITIVE' ? (initialPositiveSubstatus || 'ALL') : 'ALL');
      setPage(1);
    }
  }, [initialStatus, initialPositiveSubstatus]);

  useEffect(() => {
    setClosedReasonFilter(initialClosedReason || 'ALL');
    setPage(1);
  }, [initialClosedReason]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getLeads({
      campaignId: selectedCampaignId,
      status: statusFilter,
      positiveSubstatus: statusFilter === 'POSITIVE' && positiveSubstatusFilter !== 'ALL' ? positiveSubstatusFilter : undefined,
      closedReason: closedReasonFilter !== 'ALL' ? closedReasonFilter : undefined,
      grade: gradeFilter,
      coldOnly,
      search: searchQuery.trim() || undefined,
      sortBy,
      order,
      page,
      limit,
      tenantId,
    })
      .then((data: LeadsListResponse) => {
        if (!active) return;
        setLeads(data.leads || []);
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 1);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load leads list');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCampaignId, statusFilter, positiveSubstatusFilter, closedReasonFilter, gradeFilter, coldOnly, searchQuery, sortBy, order, page, limit, tenantId, refreshTrigger]);

  // Discover dynamic custom fields present in the current tab/page
  const dynamicColumns = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lead of leads) {
      const cf = lead.custom_fields;
      if (!cf || typeof cf !== 'object') continue;
      for (const [k, v] of Object.entries(cf)) {
        if (!v || !String(v).trim()) continue;
        const lower = k.toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
        if (HIDDEN_TABLE_CUSTOM_KEYS.has(lower)) continue;
        if (!isSuperAdmin && (lower === 'platform' || lower === 'ad id' || lower === 'adset id' || lower === 'ad set id' || lower === 'campaign id' || lower === 'form id')) {
          continue;
        }
        // Skip repeating primary grade column if it matches lead.grade verbatim
        if (lead.grade && String(v).trim() === lead.grade.trim() && /grade|class|applying_for|enquiring/i.test(lower)) {
          continue;
        }
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k]) => k);
  }, [leads, isSuperAdmin]);

  const handleResetFilters = () => {
    setStatusFilter('ALL');
    setPositiveSubstatusFilter('ALL');
    setClosedReasonFilter('ALL');
    onClearClosedReason?.();
    setSearchQuery('');
    setGradeFilter('ALL');
    setColdOnly(false);
    setSortBy('lead_date');
    setOrder('desc');
    setPage(1);
  };

  const getStatusBadge = (
    status: string,
    substatus?: string | null,
    positiveSubstatus?: string | null,
    closedReason?: string | null
  ) => {
    switch (status) {
      case 'POSITIVE':
        return (
          <div className="flex flex-col items-start gap-0.5">
            <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              Positive
            </span>
            <span
              className={`text-[10px] font-semibold ps-1 ${
                positiveSubstatus === 'CONVERTED' ? 'text-teal-700' : 'text-emerald-600'
              }`}
            >
              {positiveSubstatus === 'CONVERTED' ? 'Converted People' : 'Interested People'}
            </span>
          </div>
        );
      case 'PENDING':
        return (
          <div className="flex flex-col items-start gap-0.5">
            <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-50 text-amber-700 border border-amber-200">
              Pending
            </span>
            {substatus && (
              <span className="text-[10px] text-amber-600 font-medium ps-1">
                {substatus.replace(/_/g, ' ')}
              </span>
            )}
          </div>
        );
      case 'NEGATIVE':
        return (
          <div className="flex flex-col items-start gap-0.5">
            <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200">
              Negative
            </span>
            {closedReason && CLOSED_REASON_LABELS[closedReason] && (
              <span className="text-[10px] text-rose-600 font-medium ps-1">
                {CLOSED_REASON_LABELS[closedReason]}
              </span>
            )}
          </div>
        );
      case 'NOT_CONTACTED':
        return (
          <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            Not Contacted
          </span>
        );
      case 'INVALID_DUPLICATE':
        return (
          <div className="flex flex-col items-start gap-0.5">
            <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-purple-50 text-purple-700 border border-purple-200">
              Invalid / Dup
            </span>
            {closedReason && CLOSED_REASON_LABELS[closedReason] && (
              <span className="text-[10px] text-purple-600 font-medium ps-1">
                {CLOSED_REASON_LABELS[closedReason]}
              </span>
            )}
          </div>
        );
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-slate-100 text-slate-700">
            {status}
          </span>
        );
    }
  };

  return (
    <div id="lead-list" className="bg-white rounded-3xl border border-slate-200/90 shadow-bespoke overflow-hidden scroll-mt-24">
      {/* Header and Filter Controls */}
      <div className="p-6 border-b border-slate-200/80 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <span>Master Lead Directory</span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                {total} total
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Filter by outcome status, search student or phone numbers, and record follow-up notes.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {onOpenCsvImport && (
              <button
                onClick={onOpenCsvImport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold transition"
              >
                <svg className="w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                Import CSV
              </button>
            )}

            <button
              onClick={handleResetFilters}
              className="text-xs font-medium text-slate-500 hover:text-indigo-600 transition px-2 py-1"
            >
              Reset Filters
            </button>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {[
            { id: 'ALL', label: 'All Leads' },
            { id: 'OPEN', label: 'Open / Active' },
            { id: 'POSITIVE', label: 'Positive' },
            { id: 'PENDING', label: 'Pending' },
            { id: 'NOT_CONTACTED', label: 'Not Contacted' },
            { id: 'NEGATIVE', label: 'Negative' },
            { id: 'INVALID_DUPLICATE', label: 'Invalid / Duplicate' },
          ].map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setStatusFilter(tab.id);
                  if (tab.id !== 'POSITIVE') {
                    setPositiveSubstatusFilter('ALL');
                  }
                  if (tab.id !== 'NEGATIVE' && tab.id !== 'INVALID_DUPLICATE' && tab.id !== 'ALL') {
                    setClosedReasonFilter('ALL');
                    onClearClosedReason?.();
                  }
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  active
                    ? 'bg-[#10457C] text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Active Closed Reason Pill */}
        {closedReasonFilter !== 'ALL' && (
          <div className="flex flex-wrap items-center gap-2 ps-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
              <span>Closed Reason: {CLOSED_REASON_LABELS[closedReasonFilter] || closedReasonFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setClosedReasonFilter('ALL');
                  onClearClosedReason?.();
                  setPage(1);
                }}
                className="text-rose-500 hover:text-rose-900 font-bold ms-1 cursor-pointer"
                title="Clear closed reason filter"
              >
                ×
              </button>
            </span>
          </div>
        )}

        {/* Positive Category Sub-Filter Tabs */}
        {statusFilter === 'POSITIVE' && (
          <div className="flex flex-wrap items-center gap-1.5 ps-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 me-1">
              Positive Category:
            </span>
            {[
              { id: 'ALL', label: 'All Positive' },
              { id: 'INTERESTED', label: 'Interested People' },
              { id: 'CONVERTED', label: 'Converted People' },
            ].map((sub) => {
              const active = positiveSubstatusFilter === sub.id;
              return (
                <button
                  key={sub.id}
                  onClick={() => {
                    setPositiveSubstatusFilter(sub.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/80'
                  }`}
                >
                  {sub.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Search, Grade & Cold Filter Bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
          {/* Search Input */}
          <div className="md:col-span-6 relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, phone, custom fields, or notes..."
              className="w-full text-xs rounded-xl border border-slate-300 py-2 ps-9 pe-3 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10457C]/20 focus:border-[#10457C] shadow-xs"
            />
            <svg
              className="w-4 h-4 text-slate-400 absolute start-3 top-2.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                className="absolute end-3 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>

          {/* Dynamic Segment / Grade Dropdown */}
          <div className="md:col-span-3">
            <select
              value={gradeFilter}
              onChange={(e) => {
                setGradeFilter(e.target.value);
                setPage(1);
              }}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
            >
              <option value="ALL">All Categories / Grades</option>
              {availableGrades.map((g) => (
                <option key={g} value={g}>
                  {formatGrade(g)}
                </option>
              ))}
            </select>
          </div>

          {/* Cold Leads Toggle */}
          <div className="md:col-span-3 flex items-center">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 select-none">
              <input
                type="checkbox"
                checked={coldOnly}
                onChange={(e) => {
                  setColdOnly(e.target.checked);
                  setPage(1);
                }}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
              />
              <span className="flex items-center gap-1 text-rose-700">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                No Update in 3+ Days
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <svg className="w-8 h-8 animate-spin mb-3 text-indigo-600" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
            </svg>
            <span>Loading leads...</span>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-rose-600 text-sm">{error}</div>
        ) : leads.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 mx-auto flex items-center justify-center mb-3">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            </div>
            <h3 className="text-sm font-bold text-slate-800">No leads found</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              There are no lead records matching the current campaign tab or filters.
            </p>
            {onOpenCsvImport && (
              <button
                onClick={onOpenCsvImport}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition shadow-sm"
              >
                Upload CSV Leads
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-start border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-3 text-start whitespace-nowrap">Feedback</th>
                <th className="py-2.5 px-3 text-start whitespace-nowrap">Lead / Contact Name</th>
                <th className="py-2.5 px-3 text-start whitespace-nowrap">Phone</th>
                <th className="py-2.5 px-3 text-start whitespace-nowrap">Campaign</th>
                <th className="py-2.5 px-3 text-start whitespace-nowrap">Primary Field</th>
                {dynamicColumns.map((colKey) => (
                  <th
                    key={colKey}
                    className="py-2.5 px-3 text-start whitespace-nowrap"
                    title={colKey}
                  >
                    {formatShortHeader(colKey)}
                  </th>
                ))}
                <th className="py-2.5 px-3 text-start whitespace-nowrap cursor-pointer hover:text-slate-900" onClick={() => {
                  setSortBy('lead_date');
                  setOrder(order === 'asc' ? 'desc' : 'asc');
                }}>
                  Date {sortBy === 'lead_date' ? (order === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="py-2.5 px-3 text-start whitespace-nowrap cursor-pointer hover:text-slate-900" onClick={() => {
                  setSortBy('last_updated_at');
                  setOrder(order === 'asc' ? 'desc' : 'asc');
                }}>
                  Updated {sortBy === 'last_updated_at' ? (order === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="py-2.5 px-3 text-start min-w-[200px] max-w-[260px]">Latest Follow-Up Note</th>
                <th className="py-2.5 px-3 text-end whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leads.map((lead) => {
                const whatsAppUrl = lead.phone_normalized ? `https://wa.me/${lead.phone_normalized}` : null;
                return (
                  <tr
                    key={lead.id}
                    onClick={() => onSelectLead(lead.id)}
                    className="hover:bg-indigo-50/40 cursor-pointer transition group"
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {getStatusBadge(lead.feedback_status, lead.pending_substatus, lead.positive_substatus, lead.closed_reason)}
                    </td>

                    <td className="py-2.5 px-3 font-semibold text-slate-900 max-w-[160px] truncate" dir="auto" title={lead.parent_name}>
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="truncate">{lead.parent_name}</span>
                        {lead.is_duplicate && (
                          <span className="px-1.5 py-0.2 text-[9px] rounded bg-purple-100 text-purple-700 font-semibold shrink-0" title="Phone number recorded earlier">
                            Dup
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-slate-700 text-[11px]">{lead.phone_raw || lead.phone_normalized || 'N/A'}</span>
                        {whatsAppUrl && (
                          <a
                            href={whatsAppUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 rounded bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white transition shadow-sm"
                            title="Chat on WhatsApp"
                          >
                            <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                              <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.711 2.598 2.664-.698c.99.54 1.796.819 2.796.819 3.18 0 5.767-2.587 5.768-5.766.001-3.181-2.586-5.766-5.768-5.766zm9.969 5.766c0 5.514-4.486 10-10 10-1.823 0-3.539-.493-5.031-1.355l-5.969 1.563 1.594-5.828c-.938-1.542-1.47-3.344-1.47-5.26 0-5.514 4.486-10 10-10 5.514 0 10 4.486 10 10z"/>
                            </svg>
                          </a>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 max-w-[130px] truncate" title={lead.campaign_tab}>
                      {lead.campaign_tab}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800 text-[11px]">
                      {formatGrade(lead.grade)}
                    </td>

                    {dynamicColumns.map((colKey) => {
                      const val = lead.custom_fields?.[colKey];
                      return (
                        <td
                          key={colKey}
                          className="py-2.5 px-3 whitespace-nowrap text-slate-600 text-[11px] max-w-[160px] truncate"
                          title={val || undefined}
                        >
                          {formatCustomValue(val)}
                        </td>
                      );
                    })}

                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-500 text-[11px]">
                      {lead.lead_date ? new Date(lead.lead_date).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-500 text-[11px]">
                      {new Date(lead.last_updated_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                    </td>

                    <td className="py-2.5 px-3 max-w-[260px] text-slate-600 font-sans" dir="auto">
                      {lead.latest_note ? (
                        <p className="line-clamp-2 leading-relaxed text-[11px]" title={lead.latest_note.note_text}>
                          <span className="font-semibold text-indigo-700">S{lead.latest_note.stage}:</span> {lead.latest_note.note_text}
                        </p>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">No notes yet</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-end whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => onSelectLead(lead.id)}
                        className="px-2.5 py-1 rounded-xl text-xs font-bold text-[#10457C] bg-[#F0F5FA] hover:bg-[#10457C] hover:text-white transition shadow-2xs border border-[#10457C]/10"
                      >
                        Notes ({lead.notes_count})
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination Footer */}
      {!loading && total > 0 && (
        <div className="p-4 border-t border-slate-200/80 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <div>
            Showing <span className="font-bold text-slate-800">{(page - 1) * limit + 1}</span> to{' '}
            <span className="font-bold text-slate-800">{Math.min(total, page * limit)}</span> of{' '}
            <span className="font-bold text-slate-800">{total}</span> leads
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-medium transition"
            >
              Previous
            </button>
            <span className="px-3 py-1.5 font-semibold text-slate-700">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-medium transition"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

