import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { config } from '../config/index.js';
import * as db from '../db/index.js';
import { normalizePhone, buildWhatsAppLink } from '../services/phoneNormalizer.js';
import { parseDate, parseFollowUpCell, classifyLeadStatus } from '../services/sheetParser.js';
import { syncTenant } from '../services/syncEngine.js';
import { ISheetReader } from '../services/googleSheetsService.js';
import {
  getDashboardCache,
  setDashboardCache,
  invalidateTenantDashboardCache,
  clearAllDashboardCache,
} from '../services/dashboardCache.js';
import { getDashboardOverview } from '../services/kpiService.js';

vi.mock('../db/index.js', () => ({
  pool: {
    query: vi.fn(),
    on: vi.fn(),
  },
  query: vi.fn(),
  withTransaction: vi.fn(),
  checkDbConnection: vi.fn().mockResolvedValue(true),
}));

describe('Milestone 3 — Hybrid Sync Engine & KPI Aggregation', () => {
  const app = createApp();
  const testTenantId = 'tenant-m3-uuid';

  const adminToken = jwt.sign(
    {
      userId: 'user-admin-1',
      email: 'admin@yen.edu',
      role: 'SCHOOL_ADMIN',
      tenantId: testTenantId,
      name: 'Yen School Admin',
    },
    config.jwt.secret
  );

  const counselorToken = jwt.sign(
    {
      userId: 'user-counselor-1',
      email: 'counselor@yen.edu',
      role: 'COUNSELOR',
      tenantId: testTenantId,
      name: 'Yen Counselor',
    },
    config.jwt.secret
  );

  beforeEach(() => {
    vi.clearAllMocks();
    clearAllDashboardCache();
  });

  describe('1. Phone Normalizer & WhatsApp Link Generator', () => {
    it('normalizes local Saudi numbers (05xxxxxxxx and 5xxxxxxxx) to 9665xxxxxxxx', () => {
      expect(normalizePhone('0501234567')).toBe('966501234567');
      expect(normalizePhone('501234567')).toBe('966501234567');
      expect(normalizePhone('+966501234567')).toBe('966501234567');
      expect(normalizePhone('00966501234567')).toBe('966501234567');
    });

    it('strips spaces, dashes, parentheses, and prefixes like "p:"', () => {
      expect(normalizePhone('p: 050-123 4567')).toBe('966501234567');
      expect(normalizePhone('tel: (050) 123-4567')).toBe('966501234567');
      expect(normalizePhone('+1 (555) 234-5678')).toBe('15552345678');
    });

    it('returns null for empty, invalid, or too-short inputs', () => {
      expect(normalizePhone('')).toBeNull();
      expect(normalizePhone(null)).toBeNull();
      expect(normalizePhone('12345')).toBeNull();
    });

    it('generates valid WhatsApp chat URLs', () => {
      expect(buildWhatsAppLink('966501234567')).toBe('https://wa.me/966501234567');
      expect(buildWhatsAppLink('966501234567', 'Hello!')).toBe(
        'https://wa.me/966501234567?text=Hello!'
      );
      expect(buildWhatsAppLink(null)).toBeNull();
    });
  });

  describe('2. Sheet Regex Note & Date Parser', () => {
    it('parses dates across DD.MM.YYYY, DD/MM/YYYY, and YYYY-MM-DD formats', () => {
      const d1 = parseDate('16.11.2026');
      expect(d1).not.toBeNull();
      expect(d1?.getDate()).toBe(16);
      expect(d1?.getMonth()).toBe(10); // 0-indexed November = 10
      expect(d1?.getFullYear()).toBe(2026);

      const d2 = parseDate('2026-11-20');
      expect(d2?.getFullYear()).toBe(2026);
    });

    it('parses free-text cells with pipe-separated notes, dates, and counselor tags', () => {
      const cell =
        '16.11.2026 | sent a reminder (sara) | 17.11.2026 | answered | interested in admission (john)';
      const notes = parseFollowUpCell(cell, 1);

      expect(notes.length).toBe(2);
      expect(notes[0].counselorTag).toBe('sara');
      expect(notes[0].noteText).toContain('sent a reminder');
      expect(notes[0].stage).toBe(1);

      expect(notes[1].counselorTag).toBe('john');
      expect(notes[1].noteText).toContain('interested in admission');

      // Dash / NA placeholders in follow-up columns must not create fake notes
      expect(parseFollowUpCell('-', 3)).toEqual([]);
      expect(parseFollowUpCell('--', 3)).toEqual([]);
      expect(parseFollowUpCell('N/A', 2)).toEqual([]);
    });

    it('classifies feedback status based on keyword rules', () => {
      // Positive (Interested vs Converted)
      const pos = classifyLeadStatus('Interested in KG', ['16.11.2026 | will visit tomorrow']);
      expect(pos.feedbackStatus).toBe('POSITIVE');
      expect(pos.positiveSubstatus).toBe('INTERESTED');

      const conv = classifyLeadStatus('Admitted', ['18.11.2026 | admission completed, fee paid']);
      expect(conv.feedbackStatus).toBe('POSITIVE');
      expect(conv.positiveSubstatus).toBe('CONVERTED');

      // Negative & Invalid/Duplicate (dynamic closed reasons derived from sheet feedback/notes)
      const neg = classifyLeadStatus('Not interested', ['father declined admission']);
      expect(neg.feedbackStatus).toBe('NEGATIVE');
      expect(neg.closedReason).toBe('Not interested');

      const fees = classifyLeadStatus('', ['Fees too high for parent']);
      expect(fees.feedbackStatus).toBe('NEGATIVE');
      expect(fees.closedReason).toBe('Fees too high for parent');

      const elsewhere = classifyLeadStatus('Registered in another school', []);
      expect(elsewhere.feedbackStatus).toBe('NEGATIVE');
      expect(elsewhere.closedReason).toBe('Registered in another school');

      const noPhone = classifyLeadStatus('Invalid', ['missing contact'], undefined, false);
      expect(noPhone.feedbackStatus).toBe('INVALID_DUPLICATE');
      expect(noPhone.closedReason).toBe('No phone number');

      const invalidNum = classifyLeadStatus('Invalid number', []);
      expect(invalidNum.feedbackStatus).toBe('INVALID_DUPLICATE');
      expect(invalidNum.closedReason).toBe('Invalid number');

      // Invalid / Duplicate
      const dup = classifyLeadStatus('Duplicate', []);
      expect(dup.feedbackStatus).toBe('INVALID_DUPLICATE');

      // Not Contacted
      const nc = classifyLeadStatus('', []);
      expect(nc.feedbackStatus).toBe('NOT_CONTACTED');

      // Pending with sub-status classification
      const pendingNoAnswer = classifyLeadStatus('Pending', ['no answer (counselor)']);
      expect(pendingNoAnswer.feedbackStatus).toBe('PENDING');
      expect(pendingNoAnswer.pendingSubstatus).toBe('CALLED_NO_ANSWER');

      const pendingMsg = classifyLeadStatus('', ['sent a reminder via whatsapp']);
      expect(pendingMsg.feedbackStatus).toBe('PENDING');
      expect(pendingMsg.pendingSubstatus).toBe('MSG_NO_REPLY');

      const pendingDecision = classifyLeadStatus('', ['answered | planning for next year']);
      expect(pendingDecision.feedbackStatus).toBe('PENDING');
      expect(pendingDecision.pendingSubstatus).toBe('ANSWERED_NO_DECISION');
    });

    it('prioritizes explicit Lead Status dropdown values ahead of follow-up notes', () => {
      const noResp = classifyLeadStatus('No Response', ['No Answer']);
      expect(noResp.feedbackStatus).toBe('PENDING');
      expect(noResp.pendingSubstatus).toBe('CALLED_NO_ANSWER');

      const noRespInvalidNote = classifyLeadStatus('No Response', ['Invalid number']);
      expect(noRespInvalidNote.feedbackStatus).toBe('PENDING');

      const callLater = classifyLeadStatus('Call Later', ['Will call back later']);
      expect(callLater.feedbackStatus).toBe('PENDING');
      expect(callLater.pendingSubstatus).toBe('ANSWERED_NO_DECISION');

      const otherStatus = classifyLeadStatus('Other', ['distance is the concern']);
      expect(otherStatus.feedbackStatus).toBe('PENDING');
      expect(otherStatus.pendingSubstatus).toBe('OTHER');

      const interestedOverNote = classifyLeadStatus('Interested', ['No Answer']);
      expect(interestedOverNote.feedbackStatus).toBe('POSITIVE');
      expect(interestedOverNote.positiveSubstatus).toBe('INTERESTED');

      const notInterestedOverNote = classifyLeadStatus('Not interested', ['Looking for vacancy']);
      expect(notInterestedOverNote.feedbackStatus).toBe('NEGATIVE');
    });

    it('keeps Not Contacted / neutral tokens as NOT_CONTACTED and avoids false positives on negated or next-year phrases', () => {
      expect(classifyLeadStatus('Not Contacted', []).feedbackStatus).toBe('NOT_CONTACTED');
      expect(classifyLeadStatus('New Lead', []).feedbackStatus).toBe('NOT_CONTACTED');

      const nextYearAdm = classifyLeadStatus('', ['wants admission next year']);
      expect(nextYearAdm.feedbackStatus).toBe('PENDING');
      expect(nextYearAdm.pendingSubstatus).toBe('ANSWERED_NO_DECISION');

      expect(classifyLeadStatus('', ['not visiting campus']).feedbackStatus).toBe('NEGATIVE');
      expect(classifyLeadStatus('', ['no admission available']).feedbackStatus).toBe('NEGATIVE');
      expect(classifyLeadStatus('', ['fees unpaid yet']).feedbackStatus).toBe('PENDING');
    });
  });

  describe('3. Hybrid Sync Engine & Dynamic Campaign Discovery', () => {
    it('discovers dynamic tabs, upserts campaigns, and populates leads & notes', async () => {
      // 1. Mock tenant lookup
      vi.mocked(db.query)
        .mockResolvedValueOnce({
          rows: [
            {
              id: testTenantId,
              name: 'Yen School',
              status: 'ACTIVE',
              data_mode: 'HYBRID_SHEET',
              google_sheet_id: 'sample-sheet-id',
              keyword_rules: {},
            },
          ],
        } as any)
        // 2. Campaign upsert for Tab 1
        .mockResolvedValueOnce({ rows: [{ id: 'camp-1' }] } as any)
        // 3. Duplicate check for row 1
        .mockResolvedValueOnce({ rows: [] } as any)
        // 4. Existing lead check for row 1
        .mockResolvedValueOnce({ rows: [] } as any)
        // 5. Insert new lead row 1
        .mockResolvedValueOnce({ rows: [{ id: 'lead-1' }] } as any)
        // 6. Note exists check
        .mockResolvedValueOnce({ rows: [] } as any)
        // 7. Insert note
        .mockResolvedValueOnce({ rows: [{ id: 'note-1' }] } as any)
        // 8. Prune deleted sheet rows for campaign
        .mockResolvedValueOnce({ rows: [] } as any)
        // 9. Update tenant last_synced_at
        .mockResolvedValueOnce({ rows: [] } as any);

      const mockReader: ISheetReader = {
        async getSpreadsheetTabs() {
          return ['Facebook Ads 2026'];
        },
        async getSheetData() {
          return [
            ['Date', 'Name', 'Phone', 'Grade', 'Feedback', 'Followup - 1', 'Followup - 2', 'Followup - 3'],
            ['10.11.2026', 'Ahmed Ali', '0501112233', 'Grade 1', 'Interested', '11.11.2026 | answered (sara)', '', ''],
          ];
        },
      };

      const syncResult = await syncTenant(testTenantId, mockReader);

      expect(syncResult.success).toBe(true);
      expect(syncResult.campaignsCount).toBe(1);
      expect(syncResult.leadsProcessed).toBe(1);
    });

    it('respects status_updated_by_app: does not overwrite web app edits on subsequent syncs', async () => {
      vi.mocked(db.query)
        // 1. Tenant lookup
        .mockResolvedValueOnce({
          rows: [
            {
              id: testTenantId,
              name: 'Yen School',
              status: 'ACTIVE',
              data_mode: 'HYBRID_SHEET',
              google_sheet_id: 'sample-sheet-id',
            },
          ],
        } as any)
        // 2. Campaign upsert
        .mockResolvedValueOnce({ rows: [{ id: 'camp-1' }] } as any)
        // 3. Duplicate check
        .mockResolvedValueOnce({ rows: [] } as any)
        // 4. Existing lead lookup -> status_updated_by_app is TRUE
        .mockResolvedValueOnce({
          rows: [{ id: 'lead-existing', status_updated_by_app: true }],
        } as any)
        // 5. Update lead (does NOT touch feedback_status)
        .mockResolvedValueOnce({ rows: [] } as any)
        // 6. Note check
        .mockResolvedValueOnce({ rows: [] } as any)
        // 7. Note insert
        .mockResolvedValueOnce({ rows: [{ id: 'note-2' }] } as any)
        // 8. Prune deleted sheet rows for campaign
        .mockResolvedValueOnce({ rows: [] } as any)
        // 9. Update tenant sync timestamp
        .mockResolvedValueOnce({ rows: [] } as any);

      const mockReader: ISheetReader = {
        async getSpreadsheetTabs() {
          return ['Facebook Ads 2026'];
        },
        async getSheetData() {
          return [
            ['Date', 'Name', 'Phone', 'Grade', 'Feedback', 'Followup - 1', 'Followup - 2', 'Followup - 3'],
            ['12.11.2026', 'Khalid Omar', '0502223344', 'Grade 3', 'Dead', '18.11.2026 | new note', '', ''],
          ];
        },
      };

      const res = await syncTenant(testTenantId, mockReader);
      expect(res.success).toBe(true);
      expect(res.leadsProcessed).toBe(1);
    });

    it('detects misplaced header rows, avoids ad_name collision, parses shifted Meta rows, and captures multi-tab custom fields', async () => {
      const insertedLeads: any[] = [];
      vi.mocked(db.query).mockImplementation(async (sql: string, params?: any[]) => {
        if (sql.includes('SELECT * FROM tenants')) {
          return {
            rows: [
              {
                id: testTenantId,
                name: 'Nitte Test',
                status: 'ACTIVE',
                data_mode: 'HYBRID_SHEET',
                google_sheet_id: 'sheet-id',
                keyword_rules: {},
              },
            ],
          } as any;
        }
        if (sql.includes('INSERT INTO campaigns')) {
          return { rows: [{ id: 'camp-nis' }] } as any;
        }
        if (sql.includes('INSERT INTO leads')) {
          insertedLeads.push(params);
          return { rows: [{ id: `lead-${insertedLeads.length}` }] } as any;
        }
        return { rows: [] } as any;
      });

      const mockReader: ISheetReader = {
        async getSpreadsheetTabs() {
          return ['NIS', 'KG'];
        },
        async getSheetData(_id, tabName) {
          if (tabName === 'NIS') {
            return [
              // Row 0 sits above headers (shifted without Sr. NO)
              ['l:1539', '2026-11-17T22:53:22-05:00', 'ag:1', 'school-ad', 'as:1', 'adset', 'c:1', 'camp', 'f:1', 'form', 'false', 'ig', 'grade_8', 'Lalitha Manju', 'p:+917483048402', '', 'Bengaluru', '', '', 'CREATED', 'Number busy'],
              // Actual header row is Row 1
              ['id', 'Sr . NO ', 'created_time', 'ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name', 'form_id', 'form_name', 'is_organic', 'platform', 'which_grade_are_you_enquiring_about_for_2027–28?', 'full_name', 'phone_number', 'email', 'city', 'inbox_url', 'lead_status', 'FOLLOW UP - 1', 'FOLOW UP - 2'],
              // Row 2 follows Row 1 headers
              ['', '1', '2026-11-16T11:17:52-05:00', 'ag:1', 'school-ad', 'as:1', 'adset', 'c:1', 'camp', 'f:1', 'form', 'false', 'ig', 'grade_5', 'Raghu Reddy', 'p:+919986181439', 'raghu@example.com', 'Bengaluru', '', 'CREATED', '', ''],
            ];
          }
          // KG tab with mixed schema row (R0 headers, R1 standard, R2 Meta-shifted)
          return [
            ['id', 'is_organic', 'platform', 'which_class_are_you_applying_for?', 'when_would_you_like_to_visit_the_school?', 'full_name', 'phone_number', 'city', 'lead_status', 'FOLLOW UP - 1'],
            ['l:1', 'false', 'fb', 'lkg', 'just_exploring_', 'Amala Sabu', 'p:+919567531939', 'Perintalmanna', '', 'No Answer'],
            ['l:2', '2026-12-01T00:04:07-05:00', 'ag:2', 'kg-offer', 'as:2', 'nis-kg-earlybird', 'c:2', 'nis-kg-camp', 'CREATED', 'f:2', 'kg-form', 'false', 'ig', 'nursery', 'this_week', 'SaLmAN', 'p:+918971728901', 'Bengaluru', 'Not interested'],
          ];
        },
      };

      const res = await syncTenant(testTenantId, mockReader);
      expect(res.success).toBe(true);
      expect(res.leadsProcessed).toBe(4);
      // Verify pre-header row (Lalitha Manju), Raghu Reddy (untouched CREATED -> NOT_CONTACTED), Amala Sabu, and shifted KG row (SaLmAN)
      expect(insertedLeads[0][4]).toBe('Lalitha Manju');
      expect(insertedLeads[0][5]).toBe('p:+917483048402');
      expect(insertedLeads[1][4]).toBe('Raghu Reddy');
      expect(insertedLeads[1][8]).toBe('NOT_CONTACTED');
      expect(insertedLeads[2][4]).toBe('Amala Sabu');
      expect(insertedLeads[3][4]).toBe('SaLmAN');
      expect(insertedLeads[3][5]).toBe('p:+918971728901');
      expect(insertedLeads[3][7]).toBe('nursery');
      expect(insertedLeads[3][8]).toBe('NEGATIVE');
      expect(JSON.parse(insertedLeads[1][13]).City).toBe('Bengaluru');
      expect(JSON.parse(insertedLeads[3][13]).City).toBe('Bengaluru');
    });

    it('matches unnumbered/misspelled follow-up column ("follwup ") and prunes deleted sheet rows', async () => {
      const insertedLeads: any[] = [];
      const deleteQueries: Array<{ sql: string; params: any[] }> = [];

      vi.mocked(db.query).mockImplementation(async (sql: string, params?: any[]) => {
        if (sql.includes('SELECT * FROM tenants')) {
          return {
            rows: [
              {
                id: testTenantId,
                name: 'Nitte Test',
                status: 'ACTIVE',
                data_mode: 'HYBRID_SHEET',
                google_sheet_id: 'sheet-id',
                keyword_rules: {},
              },
            ],
          } as any;
        }
        if (sql.includes('INSERT INTO campaigns')) {
          return { rows: [{ id: 'camp-primary' }] } as any;
        }
        if (sql.includes('INSERT INTO leads')) {
          insertedLeads.push(params);
          return { rows: [{ id: `lead-primary-${insertedLeads.length}` }] } as any;
        }
        if (sql.includes('DELETE FROM leads')) {
          deleteQueries.push({ sql, params: params || [] });
          return { rows: [] } as any;
        }
        return { rows: [] } as any;
      });

      const mockReader: ISheetReader = {
        async getSpreadsheetTabs() {
          return ['PRIMARY'];
        },
        async getSheetData() {
          return [
            ['id', 'created_time', 'ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name', 'form_id', 'form_name', 'is_organic', 'platform', 'which_class_are_you_applying_for?', 'when_would_you_like_to_visit_the_school?', 'full_name', 'phone_number', 'lead_status', 'follwup '],
            ['l:1', '2026-11-29T23:11:29+05:30', 'ag:1', 'primary-ad', 'as:1', 'adset', 'c:1', 'camp', 'f:1', 'form', 'false', 'ig', 'grade_3-4', 'this_week', 'Pravin Tiwari', 'p:+919810121989', 'CREATED', 'Voice  mail'],
            ['l:2', '2026-11-29T20:45:17+05:30', 'ag:1', 'primary-ad', 'as:1', 'adset', 'c:1', 'camp', 'f:1', 'form', 'false', 'fb', 'grade_5_', 'just_exploring', 'Mamth Pandy', 'p:+918431297466', 'CREATED', 'Not interested '],
            ['l:3', '2026-11-24T14:45:07+05:30', 'ag:1', 'primary-ad', 'as:1', 'adset', 'c:1', 'camp', 'f:1', 'form', 'false', 'fb', 'grade_1-2', 'this_month', 'Rupa Vishwakarma', 'p:+918789918979', 'CREATED', 'Will try visiting this saturday for Grade 1'],
          ];
        },
      };

      const res = await syncTenant(testTenantId, mockReader);
      expect(res.success).toBe(true);
      expect(res.leadsProcessed).toBe(3);

      // Voice mail -> PENDING (CALLED_NO_ANSWER), Not interested -> NEGATIVE, Will try visiting -> POSITIVE
      expect(insertedLeads[0][8]).toBe('PENDING');
      expect(insertedLeads[0][9]).toBe('CALLED_NO_ANSWER');
      expect(insertedLeads[1][8]).toBe('NEGATIVE');
      expect(insertedLeads[2][8]).toBe('POSITIVE');

      // Verify stale sheet row cleanup ran with the 3 active hashes
      expect(deleteQueries.length).toBe(1);
      expect(deleteQueries[0].params[0]).toBe(testTenantId);
      expect(deleteQueries[0].params[1]).toBe('camp-primary');
      expect(deleteQueries[0].params[2]).toHaveLength(3);
    });

    it('prioritizes "Lead Status " dropdown column over "Remark " column and classifies statuses accurately', async () => {
      const insertedLeads: any[] = [];

      vi.mocked(db.query).mockImplementation(async (sql: string, params?: any[]) => {
        if (sql.includes('SELECT * FROM tenants')) {
          return {
            rows: [
              {
                id: testTenantId,
                name: 'NIS School',
                status: 'ACTIVE',
                data_mode: 'HYBRID_SHEET',
                google_sheet_id: 'nis-sheet-id',
                keyword_rules: {},
              },
            ],
          } as any;
        }
        if (sql.includes('INSERT INTO campaigns')) {
          return { rows: [{ id: 'camp-nis-kg' }] } as any;
        }
        if (sql.includes('INSERT INTO leads')) {
          insertedLeads.push(params);
          return { rows: [{ id: `lead-kg-${insertedLeads.length}` }] } as any;
        }
        return { rows: [] } as any;
      });

      const mockReader: ISheetReader = {
        async getSpreadsheetTabs() {
          return ['NIS KG'];
        },
        async getSheetData() {
          return [
            ['NIS KG Leads'],
            ['created_time', 'full_name', 'phone_number', 'city', 'which_class_are_you_applying_for?', 'when_would_you_like_to_visit_the_school?', 'Lead Status ', 'Followup -1 ', 'Followup -2 ', 'Remark '],
            ['2026-12-03T13:50:10+05:30', 'Muskan Thakur', 'p:+916203308256', 'Jamshedpur', 'nursery', 'just_exploring_', 'No Response ', 'No Answer', '', ''],
            ['2026-12-03T12:40:50+05:30', 'apoorva r', 'p:+919035504022', 'Bangalore', 'ukg', 'this_month', 'Not interested ', 'Looking for vacancy', '', ''],
            ['2026-12-01T14:31:02+05:30', 'Shilpa Ramachandra', 'p:+918123534191', 'Bengaluru', 'lkg', 'this_week', 'Interested ', 'Looking for LKG', '', ''],
            ['2026-12-02T10:00:00+05:30', 'Uncontacted Lead', 'p:+919900112233', 'Bengaluru', 'lkg', 'this_week', '', '', '', ''],
          ];
        },
      };

      const res = await syncTenant(testTenantId, mockReader);
      expect(res.success).toBe(true);
      expect(res.leadsProcessed).toBe(4);

      // No Response -> PENDING (CALLED_NO_ANSWER), Not interested -> NEGATIVE, Interested -> POSITIVE, Blank -> NOT_CONTACTED
      expect(insertedLeads[0][8]).toBe('PENDING');
      expect(insertedLeads[0][9]).toBe('CALLED_NO_ANSWER');
      expect(insertedLeads[1][8]).toBe('NEGATIVE');
      expect(insertedLeads[2][8]).toBe('POSITIVE');
      expect(insertedLeads[2][14]).toBe('INTERESTED');
      expect(insertedLeads[3][8]).toBe('NOT_CONTACTED');
    });

    it('falls back to other counselor columns (Comments, Call Status, Notes, Stage) when Lead Status is absent or neutral ("created")', async () => {
      const insertedLeads: any[] = [];

      vi.mocked(db.query).mockImplementation(async (sql: string, params?: any[]) => {
        if (sql.includes('SELECT * FROM tenants')) {
          return {
            rows: [
              {
                id: testTenantId,
                name: 'YIS - KSA',
                status: 'ACTIVE',
                data_mode: 'MICROSOFT_EXCEL',
                excel_config: { shareUrl: 'https://contoso-my.sharepoint.com/:x:/p/operations/mock' },
                keyword_rules: {},
              },
            ],
          } as any;
        }
        if (sql.includes('INSERT INTO campaigns')) {
          return { rows: [{ id: 'camp-yis-ksa' }] } as any;
        }
        if (sql.includes('INSERT INTO leads')) {
          insertedLeads.push(params);
          return { rows: [{ id: `lead-yis-${insertedLeads.length}` }] } as any;
        }
        return { rows: [] } as any;
      });

      const mockReader: ISheetReader = {
        async getSpreadsheetTabs() {
          return ['Meta Ads', 'Admissions'];
        },
        async getSheetData(_target: string, tabName: string) {
          if (tabName === 'Meta Ads') {
            return [
              ['created_time', 'full_name', 'phone_number', 'when_would_you_like_to_visit_the_school?', 'lead_status', 'Followup - 1', 'Comments', 'Stage'],
              ['2026-12-10', 'Amina Noor', '0501111111', 'this_week', 'created', 'No Answer', 'Positive - campus visit scheduled', ''],
              ['2026-12-10', 'Bilal Khan', '0502222222', 'this_month', 'created', 'Called once', '', 'Admitted'],
              ['2026-12-10', 'Sara Ali', '0503333333', 'this_week', 'created', '', '', ''],
            ];
          }
          return [
            ['Date', 'Name', 'Phone', 'Call Status', 'Notes'],
            ['2026-12-11', 'Omar Tariq', '0504444444', 'No Answer', 'Intrested in Grade 2'],
            ['2026-12-11', 'Huda Zaid', '0505555555', 'Not interested', ''],
          ];
        },
      };

      const res = await syncTenant(testTenantId, mockReader);
      expect(res.success).toBe(true);
      expect(res.leadsProcessed).toBe(5);

      // Meta Ads tab: lead_status is "created" (neutral), so Comments / Stage are used
      expect(insertedLeads[0][8]).toBe('POSITIVE');
      expect(insertedLeads[0][14]).toBe('INTERESTED');
      expect(insertedLeads[1][8]).toBe('POSITIVE');
      expect(insertedLeads[1][14]).toBe('CONVERTED');
      // Question column "this_week" must NOT flip uncontacted lead to contacted/positive
      expect(insertedLeads[2][8]).toBe('NOT_CONTACTED');

      // Admissions tab: no Lead Status column at all; Call Status + Notes are used
      expect(insertedLeads[3][8]).toBe('POSITIVE');
      expect(insertedLeads[3][14]).toBe('INTERESTED');
      expect(insertedLeads[4][8]).toBe('NEGATIVE');
    });
  });

  describe('4. In-Memory LRU Cache', () => {
    it('sets, retrieves, and invalidates dashboard cache entries for a tenant', () => {
      setDashboardCache(testTenantId, { totalLeads: 42 });
      expect(getDashboardCache(testTenantId)).toEqual({ totalLeads: 42 });

      invalidateTenantDashboardCache(testTenantId);
      expect(getDashboardCache(testTenantId)).toBeUndefined();
    });
  });

  describe('5. KPI Calculations & Zero Division Safety', () => {
    it('gracefully evaluates to 0 and empty arrays when a tenant has zero leads', async () => {
      vi.mocked(db.query)
        // 1. Tenant lookup
        .mockResolvedValueOnce({
          rows: [
            {
              id: testTenantId,
              name: 'Empty School',
              timezone: 'Asia/Riyadh',
              data_mode: 'HYBRID_SHEET',
            },
          ],
        } as any)
        // 2. Stats query -> all zeros
        .mockResolvedValueOnce({
          rows: [
            {
              total_leads: 0,
              unique_people: 0,
              followed_count: 0,
              remaining_not_contacted: 0,
              positive_count: 0,
              pending_count: 0,
              negative_count: 0,
              not_contacted_count: 0,
              invalid_duplicate_count: 0,
              avg_days_to_contact: null,
            },
          ],
        } as any)
        // 3. Funnel query
        .mockResolvedValueOnce({
          rows: [{ stage1_completed: 0, stage2_completed: 0, stage3_completed: 0 }],
        } as any)
        // 4. Campaigns query
        .mockResolvedValueOnce({ rows: [] } as any)
        // 5. Daily intake
        .mockResolvedValueOnce({ rows: [] } as any)
        // 6. Priority leads
        .mockResolvedValueOnce({ rows: [] } as any)
        // 7. Recent activities
        .mockResolvedValueOnce({ rows: [] } as any);

      const overview = await getDashboardOverview(testTenantId, undefined, true);

      expect(overview.kpiCards.totalLeads).toBe(0);
      expect(overview.kpiCards.followedPercent).toBe(0);
      expect(overview.kpiCards.positiveRatePercent).toBe(0);
      expect(overview.kpiCards.replyRatePercent).toBe(0);
      expect(overview.kpiCards.daysToFirstContact).toBeNull();
      expect(overview.feedbackSplit.positive.percent).toBe(0);
      expect(overview.campaigns).toEqual([]);
      expect(overview.dailyIntake).toEqual([]);
    });

    it('computes accurate KPI cards, split bar, funnel, and priority leads when leads exist', async () => {
      vi.mocked(db.query)
        // 1. Tenant lookup
        .mockResolvedValueOnce({
          rows: [
            {
              id: testTenantId,
              name: 'Active School',
              timezone: 'Asia/Riyadh',
              data_mode: 'HYBRID_SHEET',
              last_synced_at: new Date().toISOString(),
            },
          ],
        } as any)
        // 2. Stats query
        .mockResolvedValueOnce({
          rows: [
            {
              total_leads: 100,
              unique_people: 90,
              followed_count: 70,
              remaining_not_contacted: 30,
              positive_count: 40,
              pending_count: 20,
              negative_count: 10,
              not_contacted_count: 30,
              invalid_duplicate_count: 5,
              pending_msg_no_reply: 10,
              pending_called_no_answer: 5,
              pending_answered_no_decision: 5,
              pending_other: 0,
              avg_days_to_contact: 1.5,
              new_leads_last_7_days: 25,
              going_cold_alert: 8,
            },
          ],
        } as any)
        // 3. Funnel query
        .mockResolvedValueOnce({
          rows: [{ stage1_completed: 70, stage2_completed: 40, stage3_completed: 20 }],
        } as any)
        // 4. Campaigns query
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'camp-1',
              tab_name: 'Campaign 1',
              display_order: 0,
              total_leads: 60,
              today_leads: 4,
              followed_count: 45,
              positive_count: 25,
              answered_count: 35,
            },
          ],
        } as any)
        // 5. Daily intake
        .mockResolvedValueOnce({
          rows: [{ intake_date: '2026-11-20', lead_count: 15 }],
        } as any)
        // 6. Priority leads
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'lead-1',
              parent_name: 'Omar Farooq',
              phone_raw: '0501234567',
              phone_normalized: '966501234567',
              grade: 'Grade 2',
              feedback_status: 'POSITIVE',
              pending_substatus: null,
              campaign_name: 'Campaign 1',
              lead_date: '2026-11-20',
              last_updated_at: '2026-11-22T10:00:00Z',
              whatsapp_url: 'https://wa.me/966501234567',
            },
          ],
        } as any)
        // 7. Recent activities
        .mockResolvedValueOnce({ rows: [] } as any);

      const overview = await getDashboardOverview(testTenantId, undefined, true);

      expect(overview.kpiCards.totalLeads).toBe(100);
      expect(overview.kpiCards.uniquePeople).toBe(90);
      expect(overview.kpiCards.repeats).toBe(10);
      expect(overview.kpiCards.followedPercent).toBe(70);
      // Positive Rate % = 40 / (40 + 10) = 80%
      expect(overview.kpiCards.positiveRatePercent).toBe(80);
      // Reply Rate % = (40 + 10) / (70 - 5) = 50 / 65 = 77%
      expect(overview.kpiCards.replyRatePercent).toBe(77);
      expect(overview.kpiCards.daysToFirstContact).toBe(1.5);
      expect(overview.feedbackSplit.positive.percent).toBe(40);
      expect(overview.campaigns.length).toBe(1);
      expect(overview.campaigns[0].todayLeads).toBe(4);
      expect(overview.priorityLeads.length).toBe(1);
    });

    it('categorises F2 and F3 funnel stages for interested leads only and breaks down positive count by stage', async () => {
      vi.mocked(db.query)
        .mockResolvedValueOnce({
          rows: [{ id: testTenantId, name: 'YIS - KSA', timezone: 'Asia/Riyadh', data_mode: 'MICROSOFT_EXCEL' }],
        } as any)
        .mockResolvedValueOnce({
          rows: [
            {
              total_leads: 100,
              unique_people: 96,
              followed_count: 85,
              remaining_not_contacted: 15,
              positive_count: 40,
              pending_count: 30,
              negative_count: 15,
              not_contacted_count: 15,
              invalid_duplicate_count: 0,
            },
          ],
        } as any)
        .mockResolvedValueOnce({
          rows: [
            {
              stage1_completed: 85,
              stage1_positive: 40,
              stage2_completed: 28,
              stage2_positive: 28,
              stage3_completed: 10,
              stage3_positive: 10,
              positive_f1_only: 12,
              positive_f2_only: 18,
              positive_f3: 10,
            },
          ],
        } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any);

      const overview = await getDashboardOverview(testTenantId, undefined, true);

      expect(overview.funnel.stage1).toEqual({
        completed: 85,
        openWaiting: 15,
        eligible: 100,
        positiveCount: 40,
      });
      expect(overview.funnel.stage2).toEqual({
        completed: 28,
        openWaiting: 12,
        eligible: 40,
        positiveCount: 28,
      });
      expect(overview.funnel.stage3).toEqual({
        completed: 10,
        openWaiting: 18,
        eligible: 28,
        positiveCount: 10,
      });
      expect(overview.funnel.positiveByStage).toEqual({
        f1Only: 12,
        f2: 18,
        f3: 10,
        totalPositive: 40,
      });
    });
  });

  describe('6. REST Endpoints (GET /api/dashboard/overview & /campaigns)', () => {
    it('returns dashboard overview to authenticated SCHOOL_ADMIN', async () => {
      // Mock tenant query for overview
      vi.mocked(db.query)
        .mockResolvedValueOnce({
          rows: [{ id: testTenantId, name: 'Yen School', data_mode: 'HYBRID_SHEET' }],
        } as any)
        .mockResolvedValueOnce({
          rows: [{ total_leads: 10, followed_count: 5, positive_count: 3 }],
        } as any)
        .mockResolvedValueOnce({ rows: [{ stage1_completed: 5 }] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any);

      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Cookie', [`${config.cookie.name}=${adminToken}`]);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('kpiCards');
      expect(res.body).toHaveProperty('feedbackSplit');
      expect(res.body).toHaveProperty('funnel');
      expect(res.body).toHaveProperty('campaigns');
    });

    it('returns dashboard overview to authenticated COUNSELOR', async () => {
      vi.mocked(db.query)
        .mockResolvedValueOnce({
          rows: [{ id: testTenantId, name: 'Yen School', data_mode: 'HYBRID_SHEET' }],
        } as any)
        .mockResolvedValueOnce({
          rows: [{ total_leads: 10, followed_count: 5, positive_count: 3 }],
        } as any)
        .mockResolvedValueOnce({ rows: [{ stage1_completed: 5 }] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any)
        .mockResolvedValueOnce({ rows: [] } as any);

      const res = await request(app)
        .get('/api/dashboard/overview')
        .set('Cookie', [`${config.cookie.name}=${counselorToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.kpiCards.totalLeads).toBe(10);
    });

    it('returns campaigns list to authenticated user', async () => {
      vi.mocked(db.query).mockResolvedValueOnce({
        rows: [
          { id: 'camp-1', tab_name: 'Campaign Alpha', display_order: 0, is_active: true },
          { id: 'camp-2', tab_name: 'Campaign Beta', display_order: 1, is_active: true },
        ],
      } as any);

      const res = await request(app)
        .get('/api/dashboard/campaigns')
        .set('Cookie', [`${config.cookie.name}=${adminToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.length).toBe(2);
      expect(res.body[0].tab_name).toBe('Campaign Alpha');
    });

    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/dashboard/overview');
      expect(res.status).toBe(401);
    });
  });
});
