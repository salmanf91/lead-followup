import crypto from 'crypto';
import { query } from '../db/index.js';
import { ISheetReader, defaultSheetsService } from './googleSheetsService.js';
import { MicrosoftExcelService } from './microsoftExcelService.js';
import { normalizePhone } from './phoneNormalizer.js';
import { parseDate, parseFollowUpCell, classifyLeadStatus } from './sheetParser.js';
import { invalidateTenantDashboardCache } from './dashboardCache.js';

// In-memory active sync lock to guarantee single-flight execution per tenant
const activeSyncs = new Set<string>();

export interface SyncResult {
  success: boolean;
  tenantId: string;
  campaignsCount: number;
  leadsProcessed: number;
  lastSyncedAt: Date;
  message: string;
}

const SYSTEM_IGNORED_HEADERS = new Set([
  'id',
  'sr . no',
  'sr no',
  'sr. no',
  'ad_id',
  'adset_id',
  'campaign_id',
  'form_id',
  'is_organic',
  'column 1',
  'lead_status',
]);

const HEADER_SCORE_TOKENS = [
  'full_name',
  'fullname',
  'name',
  'phone_number',
  'phone',
  'mobile',
  'created_time',
  'lead status',
  'lead_status',
  'status',
  'ad_name',
  'campaign_name',
  'form_name',
  'is_organic',
  'platform',
  'follow up',
  'followup',
  'folow up',
  'follwup',
  'email',
  'city',
  'date',
  'grade',
  'feedback',
  'remarks',
  'comments',
  'notes',
  'outcome',
  'result',
  'stage',
];

function isMetaSystemValue(val: string): boolean {
  const v = (val || '').trim();
  return /^(l|ag|as|c|f):/i.test(v);
}

function looksLikePhoneCell(val: string): boolean {
  const v = (val || '').trim();
  if (!v || isMetaSystemValue(v) || /^https?:/i.test(v)) return false;
  // Never confuse calendar dates (e.g. YYYY-MM-DD or DD/MM/YYYY) or academic year ranges (e.g. 2026-2027) with phone numbers
  if (
    /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:[T\s].*)?$/.test(v) ||
    /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(v) ||
    /^\d{4}\s*[-–]\s*\d{4}$/.test(v)
  ) {
    return false;
  }
  const digits = v.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  return /^p:/i.test(v) || /^\+?[\d\s\-()]{7,18}$/.test(v);
}

export function detectHeaderRowIndex(rows: string[][]): number {
  let bestIdx = 0;
  let bestScore = -1;
  const maxCheck = Math.min(10, rows.length);

  for (let r = 0; r < maxCheck; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;

    // Skip rows that clearly hold Meta record values or phone numbers
    const first = (row[0] || '').trim();
    if (/^l:/i.test(first) || row.some((cell) => /^p:\+?\d{7,}/.test((cell || '').trim()))) {
      continue;
    }

    let score = 0;
    for (const cell of row) {
      const lower = (cell || '').toLowerCase().trim();
      if (!lower) continue;
      if (HEADER_SCORE_TOKENS.some((tok) => lower === tok || lower.includes(tok))) {
        score++;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }

  return bestScore >= 2 ? bestIdx : 0;
}

export function formatCustomFieldLabel(rawHeader: string): string {
  return rawHeader
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => (word.length > 0 ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

const NEUTRAL_SHEET_STATUS_RE =
  /^(created|new|new\s+lead|open|na|n\/a|none|nil|blank|not\s*contacted|uncontacted|fresh|fresh\s+lead|to\s+be\s+contacted|pending\s+contact|not\s+called|0|[\s\-_.–—*]+)$/i;

function isExcludedStatusHeader(h: string): boolean {
  return (
    h.includes('?') ||
    /\b(ad|adset|campaign|form|delivery)[\s_-]*status\b/i.test(h) ||
    /\b(date|dat|time|timestamp|created_time|created_at|id)\b/i.test(h)
  );
}

function mapHeaders(rawHeaders: string[]) {
  const headers = rawHeaders.map((h) => h.toLowerCase().trim());

  // Prioritize exact lead name headers, avoiding ad_name / campaign_name / form_name / adset_name
  let nameIdx = headers.findIndex((h) =>
    ['full_name', 'fullname', 'parent_name', 'student_name', 'lead_name', 'candidate_name', 'name', 'الاسم'].includes(h)
  );
  if (nameIdx === -1) {
    nameIdx = headers.findIndex(
      (h) =>
        (h.includes('name') || h.includes('student') || h.includes('parent') || h.includes('candidate') || h.includes('اسم')) &&
        !h.includes('ad_name') &&
        !h.includes('adset_name') &&
        !h.includes('campaign_name') &&
        !h.includes('form_name') &&
        !h.includes('tab_name') &&
        !h.includes('sheet_name')
    );
  }

  let phoneIdx = headers.findIndex((h) => ['phone_number', 'phone', 'mobile', 'contact_number'].includes(h));
  if (phoneIdx === -1) {
    phoneIdx = headers.findIndex(
      (h) =>
        (h.includes('phone') || h.includes('mobile') || h.includes('whatsapp') || h.includes('contact') || h.includes('هاتف') || h.includes('جوال')) &&
        !h.includes('id')
    );
  }

  let dateIdx = headers.findIndex((h) => ['created_time', 'created_at', 'date', 'lead_date', 'submitted_at', 'timestamp', 'تاريخ'].includes(h));
  if (dateIdx === -1) {
    dateIdx = headers.findIndex((h) => h.includes('date') || h.includes('created_time') || h.includes('تاريخ'));
  }

  let gradeIdx = headers.findIndex(
    (h) =>
      h.includes('grade') ||
      h.includes('class') ||
      h.includes('experience') ||
      h.includes('enquiring') ||
      h.includes('applying') ||
      h.includes('program') ||
      h.includes('course') ||
      h.includes('role') ||
      h.includes('service') ||
      h.includes('صف')
  );
  if (gradeIdx === -1) {
    gradeIdx = headers.findIndex((h) => h.includes('?'));
  }

  // Prioritize explicit Status / Lead Status dropdown columns ahead of Remark / Feedback / Comments / Notes columns
  const statusExactTokens = new Set(['lead status', 'lead_status', 'leadstatus', 'status', 'حالة', 'outcome', 'feedback']);
  const secondaryExactTokens = new Set([
    'remarks',
    'remark',
    'comments',
    'comment',
    'notes',
    'note',
    'response',
    'result',
    'stage',
    'lead stage',
    'disposition',
    'update',
    'updates',
    'call status',
    'call_status',
    'followup status',
    'followup_status',
    'admission status',
    'admission_status',
    'enrollment status',
    'enrollment_status',
    'interview status',
    'interview_status',
    'assessment status',
    'assessment_status',
    'visit status',
    'visit_status',
    'final status',
    'final_status',
    'current status',
    'current_status',
    'lead quality',
    'quality',
  ]);

  let feedbackIdx = headers.findIndex((h) => statusExactTokens.has(h));
  let hasExplicitLeadStatusColumn = feedbackIdx !== -1;
  if (feedbackIdx === -1) {
    feedbackIdx = headers.findIndex(
      (h) =>
        !isExcludedStatusHeader(h) &&
        (/\blead[\s_-]*status\b/i.test(h) || (/\bstatus\b/i.test(h) && !/\bcall[\s_-]*status\b/i.test(h)))
    );
    if (feedbackIdx !== -1) {
      hasExplicitLeadStatusColumn = true;
    }
  }
  if (feedbackIdx === -1) {
    feedbackIdx = headers.findIndex((h) => secondaryExactTokens.has(h));
  }
  if (feedbackIdx === -1) {
    feedbackIdx = headers.findIndex(
      (h) =>
        !isExcludedStatusHeader(h) &&
        (h.includes('feedback') ||
          h.includes('remark') ||
          h.includes('comment') ||
          h.includes('note') ||
          h.includes('status') ||
          h.includes('outcome') ||
          h.includes('disposition') ||
          h.includes('stage') ||
          h.includes('response') ||
          h.includes('result'))
    );
  }

  let followup1Idx = headers.findIndex((h) => /fol{1,2}o?w[\s_-]*u?p+[\s_-]*-?[\s_-]*1\b|1st[\s_-]*fol{1,2}o?w|متابعة\s*1/i.test(h));
  let followup2Idx = headers.findIndex((h) => /fol{1,2}o?w[\s_-]*u?p+[\s_-]*-?[\s_-]*2\b|2nd[\s_-]*fol{1,2}o?w|interview|متابعة\s*2/i.test(h));
  let followup3Idx = headers.findIndex((h) => /fol{1,2}o?w[\s_-]*u?p+[\s_-]*-?[\s_-]*3\b|3rd[\s_-]*fol{1,2}o?w|متابعة\s*3/i.test(h));

  // Fallback for unnumbered follow-up columns (e.g. "follwup ", "Follow up", "Follow-up Notes")
  const unnumberedFollowups = headers
    .map((h, idx) => ({ h, idx }))
    .filter(
      ({ h, idx }) =>
        idx !== followup1Idx &&
        idx !== followup2Idx &&
        idx !== followup3Idx &&
        idx !== feedbackIdx &&
        !/status/i.test(h) &&
        /\bfol{1,2}o?w[\s_-]*u?p+\b/i.test(h)
    )
    .map((item) => item.idx);

  for (const idx of unnumberedFollowups) {
    if (followup1Idx === -1) followup1Idx = idx;
    else if (followup2Idx === -1) followup2Idx = idx;
    else if (followup3Idx === -1) followup3Idx = idx;
  }

  // Collect any additional counselor feedback / remarks / comments / notes / stage columns
  // so that if Lead Status is absent or neutral (e.g. Meta's "created"), status & positive count still resolve accurately.
  const coreUsedIndices = new Set(
    [nameIdx, phoneIdx, dateIdx, gradeIdx, feedbackIdx, followup1Idx, followup2Idx, followup3Idx].filter((i) => i >= 0)
  );
  const secondaryFeedbackIndices: number[] = [];
  for (let i = 0; i < headers.length; i++) {
    if (coreUsedIndices.has(i)) continue;
    const h = headers[i];
    if (!h || SYSTEM_IGNORED_HEADERS.has(h) || isExcludedStatusHeader(h)) continue;
    if (
      statusExactTokens.has(h) ||
      secondaryExactTokens.has(h) ||
      h.includes('feedback') ||
      h.includes('remark') ||
      h.includes('comment') ||
      h.includes('note') ||
      h.includes('status') ||
      h.includes('outcome') ||
      h.includes('disposition') ||
      h.includes('stage') ||
      h.includes('response') ||
      h.includes('result') ||
      /\bfol{1,2}o?w[\s_-]*u?p+|\bcall[\s_-]*\d+\b/i.test(h)
    ) {
      secondaryFeedbackIndices.push(i);
    }
  }

  return {
    headers,
    rawHeaders,
    dateIdx,
    nameIdx,
    phoneIdx,
    gradeIdx,
    feedbackIdx,
    hasExplicitLeadStatusColumn,
    secondaryFeedbackIndices,
    followup1Idx,
    followup2Idx,
    followup3Idx,
  };
}

/**
 * Extracts normalized row values, automatically recovering when a row was appended
 * with a shifted Meta Lead Ads / webhook schema (or appears above the header row).
 */
function extractRowFields(
  row: string[],
  rowIndex: number,
  headerRowIndex: number,
  mapping: ReturnType<typeof mapHeaders>
) {
  const {
    headers,
    rawHeaders,
    dateIdx,
    nameIdx,
    phoneIdx,
    gradeIdx,
    feedbackIdx,
    hasExplicitLeadStatusColumn,
    secondaryFeedbackIndices,
    followup1Idx,
    followup2Idx,
    followup3Idx,
  } = mapping;

  const headerPhoneVal = phoneIdx >= 0 ? row[phoneIdx] || '' : '';
  const headerNameVal = nameIdx >= 0 ? row[nameIdx] || '' : '';
  const headerHasValidPhone = phoneIdx >= 0 && looksLikePhoneCell(headerPhoneVal);
  const detectedPhoneIdx = headerHasValidPhone ? phoneIdx : row.findIndex((cell) => looksLikePhoneCell(cell));

  const isShiftedRow =
    rowIndex < headerRowIndex ||
    (detectedPhoneIdx >= 0 &&
      (phoneIdx === -1 ||
        detectedPhoneIdx !== phoneIdx ||
        isMetaSystemValue(headerPhoneVal) ||
        isMetaSystemValue(headerNameVal)));

  let rawDate = dateIdx >= 0 ? row[dateIdx] || '' : '';
  let rawName = nameIdx >= 0 ? row[nameIdx] || '' : '';
  let rawPhone = phoneIdx >= 0 ? row[phoneIdx] || '' : '';
  let rawGrade = gradeIdx >= 0 ? row[gradeIdx] || '' : '';
  let rawFeedback = feedbackIdx >= 0 ? row[feedbackIdx] || '' : '';
  let rawF1 = followup1Idx >= 0 ? row[followup1Idx] || '' : '';
  let rawF2 = followup2Idx >= 0 ? row[followup2Idx] || '' : '';
  let rawF3 = followup3Idx >= 0 ? row[followup3Idx] || '' : '';
  let prioritizeSheetFeedback = hasExplicitLeadStatusColumn;
  const extraStatusNotes: string[] = [];
  const customFields: Record<string, string> = {};

  if (isShiftedRow && detectedPhoneIdx >= 0) {
    // Dynamic recovery using detected phone anchor & Meta Lead Ads layout
    rawPhone = row[detectedPhoneIdx] || '';
    rawName = detectedPhoneIdx > 0 ? row[detectedPhoneIdx - 1] || '' : '';

    // Find ISO timestamp or date cell near start
    rawDate =
      row.slice(0, 4).find((c) => /^\d{4}-\d{2}-\d{2}/.test((c || '').trim()) || /\b\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\b/.test((c || '').trim())) ||
      '';

    // Identify platform anchor (fb / ig / msg / wa)
    const platformIdx = row.findIndex(
      (c, idx) => idx < detectedPhoneIdx && /^(fb|ig|msg|wa|google|tiktok)$/i.test((c || '').trim())
    );

    if (platformIdx >= 0) {
      customFields['Platform'] = row[platformIdx].trim();
      const questionSlice = row.slice(platformIdx + 1, Math.max(platformIdx + 1, detectedPhoneIdx - 1));
      const questionHeaders = rawHeaders.filter(
        (h) => h.includes('?') || /grade|class|current_school|visit/i.test(h)
      );

      questionSlice.forEach((val, qIdx) => {
        const cleanVal = (val || '').trim();
        if (!cleanVal) return;
        if (qIdx === 0) {
          rawGrade = cleanVal;
        }
        const label = questionHeaders[qIdx]
          ? formatCustomFieldLabel(questionHeaders[qIdx])
          : `Form Question ${qIdx + 1}`;
        customFields[label] = cleanVal;
      });
    } else if (detectedPhoneIdx >= 2) {
      const candidateGrade = (row[detectedPhoneIdx - 2] || '').trim();
      if (candidateGrade && !isMetaSystemValue(candidateGrade)) {
        rawGrade = candidateGrade;
      }
    }

    // Collect post-phone cells (email/city/lead_status/followups)
    const afterPhone = row.slice(detectedPhoneIdx + 1);
    const followupCandidates: string[] = [];
    for (let i = 0; i < afterPhone.length; i++) {
      const val = (afterPhone[i] || '').trim();
      if (!val) continue;
      if (/^created$/i.test(val)) {
        rawFeedback = val;
        continue;
      }
      if (/^https?:/i.test(val)) {
        customFields['Inbox Url'] = val;
        continue;
      }
      if (val.includes('@') && !customFields['Email']) {
        customFields['Email'] = val;
        continue;
      }
      // First short single-token location right after phone in Meta layout is typically city
      if (i <= 1 && !customFields['City'] && val.length <= 35 && !/no answer|busy|interested|not looking|switch|call|visit|follow/i.test(val)) {
        customFields['City'] = val;
        continue;
      }
      followupCandidates.push(val);
    }
    rawF1 = followupCandidates[0] || '';
    rawF2 = followupCandidates[1] || '';
    rawF3 = followupCandidates[2] || '';
  } else {
    // Standard aligned row: capture all non-system / non-core fields into customFields
    for (let c = 0; c < headers.length; c++) {
      const lowerH = headers[c];
      const rawH = rawHeaders[c];
      const cellVal = (row[c] || '').trim();
      if (!cellVal) continue;
      if (c === nameIdx || c === phoneIdx || c === dateIdx || c === followup1Idx || c === followup2Idx || c === followup3Idx) {
        continue;
      }
      if (SYSTEM_IGNORED_HEADERS.has(lowerH)) continue;
      if (c === feedbackIdx && /^(created|new|open)$/i.test(cellVal)) continue;

      const label = formatCustomFieldLabel(rawH);
      if (label) {
        customFields[label] = cellVal;
      }
    }

    // If Lead Status is absent or neutral (e.g. Meta's "created"), fall back to other counselor feedback/remarks/notes/stage columns
    let promotedSecondaryIdx = -1;
    const primaryClean = rawFeedback.trim();
    if (!primaryClean || NEUTRAL_SHEET_STATUS_RE.test(primaryClean)) {
      prioritizeSheetFeedback = false;
      for (const secIdx of secondaryFeedbackIndices) {
        const secVal = (row[secIdx] || '').trim();
        if (secVal && !NEUTRAL_SHEET_STATUS_RE.test(secVal)) {
          rawFeedback = secVal;
          promotedSecondaryIdx = secIdx;
          break;
        }
      }
    }
    for (const secIdx of secondaryFeedbackIndices) {
      if (secIdx === promotedSecondaryIdx) continue;
      const secVal = (row[secIdx] || '').trim();
      if (secVal && !NEUTRAL_SHEET_STATUS_RE.test(secVal)) {
        extraStatusNotes.push(secVal);
      }
    }
  }

  return {
    rawDate,
    rawName: rawName.trim(),
    rawPhone: rawPhone.trim(),
    rawGrade: rawGrade.trim(),
    rawFeedback: rawFeedback.trim(),
    prioritizeSheetFeedback,
    rawF1: rawF1.trim(),
    rawF2: rawF2.trim(),
    rawF3: rawF3.trim(),
    extraStatusNotes,
    customFields,
  };
}

/**
 * Executes a full synchronization cycle for a single tenant from its connected Google Sheet.
 * Accepts an optional sheetReader for dependency injection and testing.
 */
export async function syncTenant(
  tenantId: string,
  sheetReader?: ISheetReader
): Promise<SyncResult> {
  if (activeSyncs.has(tenantId)) {
    throw new Error('Sync already in progress for this tenant');
  }

  activeSyncs.add(tenantId);

  try {
    // 1. Fetch tenant metadata
    const tenantRes = await query('SELECT * FROM tenants WHERE id = $1', [tenantId]);
    if (tenantRes.rows.length === 0) {
      throw new Error(`Tenant ${tenantId} not found`);
    }
    const tenant = tenantRes.rows[0];

    if (tenant.status !== 'ACTIVE') {
      throw new Error(`Cannot sync inactive or suspended tenant (${tenant.status})`);
    }

    let activeReader: ISheetReader;
    let sheetTarget: string;

    if (tenant.data_mode === 'MICROSOFT_EXCEL') {
      const excelCfg = tenant.excel_config || {};
      const hasTarget =
        Boolean(excelCfg.shareUrl) ||
        Boolean(excelCfg.driveId && excelCfg.itemId) ||
        Boolean(excelCfg.userEmail && excelCfg.filePath);
      if (!hasTarget) {
        throw new Error('Microsoft Excel workbook location is not configured for this tenant');
      }
      activeReader = sheetReader || new MicrosoftExcelService(excelCfg, tenantId);
      sheetTarget = JSON.stringify(excelCfg);
    } else if (tenant.data_mode === 'HYBRID_SHEET') {
      if (!tenant.google_sheet_id) {
        throw new Error('Google Sheet ID is not configured for this tenant');
      }
      activeReader = sheetReader || defaultSheetsService;
      sheetTarget = tenant.google_sheet_id;
    } else {
      throw new Error(`Tenant data mode is ${tenant.data_mode}; automated sheet sync is disabled`);
    }

    // 2. Discover spreadsheet tabs dynamically
    const tabNames = await activeReader.getSpreadsheetTabs(sheetTarget);
    if (!tabNames || tabNames.length === 0) {
      throw new Error('Workbook has no valid sheets/tabs to import');
    }

    let totalLeadsProcessed = 0;

    for (let tabIndex = 0; tabIndex < tabNames.length; tabIndex++) {
      const tabName = tabNames[tabIndex];

      // Upsert Campaign in database
      const campaignRes = await query(
        `INSERT INTO campaigns (tenant_id, tab_name, display_order, is_active)
         VALUES ($1, $2, $3, true)
         ON CONFLICT (tenant_id, tab_name)
         DO UPDATE SET display_order = EXCLUDED.display_order
         RETURNING id`,
        [tenantId, tabName, tabIndex]
      );
      const campaignId = campaignRes.rows[0].id;

      // 3. Read tab rows
      const rows = await activeReader.getSheetData(sheetTarget, tabName);
      if (!rows || rows.length < 2) {
        // Tab is empty or header-only: prune any previously sheet-synced leads for this campaign
        await query(
          `DELETE FROM leads
           WHERE tenant_id = $1
             AND campaign_id = $2
             AND external_row_hash IS NOT NULL`,
          [tenantId, campaignId]
        );
        continue;
      }

      // Smart header detection (handles pre-header or title rows)
      const headerRowIndex = detectHeaderRowIndex(rows);
      const mapping = mapHeaders(rows[headerRowIndex]);
      const activeRowHashes: string[] = [];

      // 4. Process every non-header row (including rows before a misplaced header)
      for (let r = 0; r < rows.length; r++) {
        if (r === headerRowIndex) continue;

        const row = rows[r];
        if (!row || row.every((c) => !c || !c.trim())) continue;

        const {
          rawDate,
          rawName,
          rawPhone,
          rawGrade,
          rawFeedback,
          prioritizeSheetFeedback,
          rawF1,
          rawF2,
          rawF3,
          extraStatusNotes,
          customFields,
        } = extractRowFields(row, r, headerRowIndex, mapping);

        // If core identity and followup cells are all blank, skip
        if (!rawName && !rawPhone && !rawF1 && !rawF2 && !rawF3) {
          continue;
        }

        const phoneNormalized = normalizePhone(rawPhone);
        const sheetRowNumber = r + 1; // 1-indexed spreadsheet row
        const rowFingerprint = crypto
          .createHash('sha256')
          .update(`${tenantId}:${tabName}:${sheetRowNumber}`)
          .digest('hex');
        activeRowHashes.push(rowFingerprint);

        // Parse individual notes from Followup 1/2/3
        const notes = [
          ...parseFollowUpCell(rawF1, 1),
          ...parseFollowUpCell(rawF2, 2),
          ...parseFollowUpCell(rawF3, 3),
        ];

        // Status classification
        const { feedbackStatus, pendingSubstatus, positiveSubstatus, closedReason } = classifyLeadStatus(
          rawFeedback,
          [...notes.map((n) => n.noteText), ...extraStatusNotes],
          tenant.keyword_rules,
          Boolean(phoneNormalized || rawPhone),
          prioritizeSheetFeedback
        );

        // Date parsing
        const leadDate = rawDate ? parseDate(rawDate) : null;
        let firstContactAt: Date | null = null;
        if (notes.length > 0) {
          const sorted = [...notes].sort((a, b) => a.notedAt.getTime() - b.notedAt.getTime());
          firstContactAt = sorted[0].notedAt;
        }

        // Duplicate Lead Detection
        let isDuplicate = false;
        if (phoneNormalized) {
          const dupCheck = await query(
            `SELECT id FROM leads
             WHERE tenant_id = $1 AND phone_normalized = $2 AND external_row_hash <> $3
             LIMIT 1`,
            [tenantId, phoneNormalized, rowFingerprint]
          );
          if (dupCheck.rows.length > 0) {
            isDuplicate = true;
          }
        }

        // Check if lead already exists in DB
        const existingRes = await query(
          'SELECT id, status_updated_by_app FROM leads WHERE tenant_id = $1 AND external_row_hash = $2',
          [tenantId, rowFingerprint]
        );

        let leadId: string;
        const safeName = (rawName || 'Lead').slice(0, 255);
        const safePhoneRaw = rawPhone ? rawPhone.slice(0, 50) : null;
        const safePhoneNorm = phoneNormalized ? phoneNormalized.slice(0, 30) : null;
        const safeGrade = rawGrade || null;
        const safeClosedReason = closedReason ? closedReason.slice(0, 64) : null;
        const customFieldsJson = JSON.stringify(customFields);

        if (existingRes.rows.length > 0) {
          const existing = existingRes.rows[0];
          leadId = existing.id;

          if (existing.status_updated_by_app) {
            await query(
              `UPDATE leads
               SET parent_name = $1, phone_raw = $2, phone_normalized = $3, grade = $4,
                   lead_date = COALESCE($5, lead_date), is_duplicate = $6, sheet_row_number = $7,
                   custom_fields = $8, last_updated_at = NOW()
               WHERE id = $9`,
              [
                safeName,
                safePhoneRaw,
                safePhoneNorm,
                safeGrade,
                leadDate,
                isDuplicate,
                sheetRowNumber,
                customFieldsJson,
                leadId,
              ]
            );
          } else {
            await query(
              `UPDATE leads
               SET parent_name = $1, phone_raw = $2, phone_normalized = $3, grade = $4,
                   feedback_status = $5, pending_substatus = $6, lead_date = COALESCE($7, lead_date),
                   first_contact_at = COALESCE(first_contact_at, $8), is_duplicate = $9,
                   sheet_row_number = $10, custom_fields = $11, positive_substatus = $13, closed_reason = $14, last_updated_at = NOW()
               WHERE id = $12`,
              [
                safeName,
                safePhoneRaw,
                safePhoneNorm,
                safeGrade,
                feedbackStatus,
                pendingSubstatus,
                leadDate,
                firstContactAt,
                isDuplicate,
                sheetRowNumber,
                customFieldsJson,
                leadId,
                positiveSubstatus,
                safeClosedReason,
              ]
            );
          }
        } else {
          // Insert new lead
          const insertRes = await query(
            `INSERT INTO leads (
               tenant_id, campaign_id, external_row_hash, sheet_row_number,
               parent_name, phone_raw, phone_normalized, grade,
               feedback_status, pending_substatus, is_duplicate,
               lead_date, first_contact_at, custom_fields, positive_substatus, closed_reason, last_updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
             RETURNING id`,
            [
              tenantId,
              campaignId,
              rowFingerprint,
              sheetRowNumber,
              safeName,
              safePhoneRaw,
              safePhoneNorm,
              safeGrade,
              feedbackStatus,
              pendingSubstatus,
              isDuplicate,
              leadDate,
              firstContactAt,
              customFieldsJson,
              positiveSubstatus,
              safeClosedReason,
            ]
          );
          leadId = insertRes.rows[0].id;
        }

        // If follow-up cells in sheet were cleared on a sheet-controlled lead, prune old GOOGLE_SHEET notes
        if (existingRes.rows.length > 0 && !existingRes.rows[0].status_updated_by_app && notes.length === 0) {
          await query(
            `DELETE FROM follow_up_notes WHERE lead_id = $1 AND source = 'GOOGLE_SHEET'`,
            [leadId]
          );
        }

        // Insert notes (avoid duplicate note inserts for the same lead and text)
        for (const note of notes) {
          const noteCheck = await query(
            `SELECT id FROM follow_up_notes
             WHERE lead_id = $1 AND stage = $2 AND note_text = $3
             LIMIT 1`,
            [leadId, note.stage, note.noteText]
          );

          if (noteCheck.rows.length === 0) {
            await query(
              `INSERT INTO follow_up_notes (
                 tenant_id, lead_id, stage, note_text, counselor_tag, source, noted_at
               ) VALUES ($1, $2, $3, $4, $5, 'GOOGLE_SHEET', $6)`,
              [tenantId, leadId, note.stage, note.noteText, note.counselorTag || null, note.notedAt]
            );
          }
        }

        totalLeadsProcessed++;
      }

      // 4b. Remove stale sheet-synced rows in this campaign that were deleted from the Google Sheet
      // Preserves CSV-imported / manual leads where external_row_hash IS NULL.
      if (activeRowHashes.length > 0) {
        await query(
          `DELETE FROM leads
           WHERE tenant_id = $1
             AND campaign_id = $2
             AND external_row_hash IS NOT NULL
             AND NOT (external_row_hash = ANY($3::text[]))`,
          [tenantId, campaignId, activeRowHashes]
        );
      } else {
        await query(
          `DELETE FROM leads
           WHERE tenant_id = $1
             AND campaign_id = $2
             AND external_row_hash IS NOT NULL`,
          [tenantId, campaignId]
        );
      }
    }

    // 5. Update tenant sync state on success
    const now = new Date();
    await query(
      `UPDATE tenants
       SET last_synced_at = $1, last_sync_error = NULL
       WHERE id = $2`,
      [now, tenantId]
    );

    // 6. Invalidate dashboard cache
    invalidateTenantDashboardCache(tenantId);

    return {
      success: true,
      tenantId,
      campaignsCount: tabNames.length,
      leadsProcessed: totalLeadsProcessed,
      lastSyncedAt: now,
      message: `Successfully synchronized ${totalLeadsProcessed} leads across ${tabNames.length} campaigns.`,
    };
  } catch (err: any) {
    await query(
      `UPDATE tenants
       SET last_sync_error = $1
       WHERE id = $2`,
      [err.message || 'Unknown sync error', tenantId]
    ).catch(() => {});

    throw err;
  } finally {
    activeSyncs.delete(tenantId);
  }
}

/**
 * Synchronizes all active tenants configured for HYBRID_SHEET sync.
 */
export async function syncAllActiveTenants(
  sheetReader?: ISheetReader
): Promise<{ syncedCount: number; errors: Array<{ tenantId: string; error: string }> }> {
  const res = await query(
    `SELECT id FROM tenants
     WHERE status = 'ACTIVE'
       AND (
         (data_mode = 'HYBRID_SHEET' AND google_sheet_id IS NOT NULL)
         OR
         (data_mode = 'MICROSOFT_EXCEL' AND excel_config IS NOT NULL AND excel_config::text <> '{}')
       )`
  );

  let syncedCount = 0;
  const errors: Array<{ tenantId: string; error: string }> = [];
  for (const row of res.rows) {
    try {
      await syncTenant(row.id, sheetReader);
      syncedCount++;
    } catch (err: any) {
      console.error(`[SyncScheduler] Sync failed for tenant ${row.id}:`, err.message);
      errors.push({ tenantId: row.id, error: err.message || 'Unknown sync error' });
    }
  }
  return { syncedCount, errors };
}
