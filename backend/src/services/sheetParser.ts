import { FeedbackStatus, PendingSubstatus, PositiveSubstatus, ClosedReason } from '../types/index.js';

const GENERIC_FEEDBACK_ONLY = new Set([
  'negative',
  'invalid',
  'closed',
  'created',
  'new',
  'open',
  'na',
  'n/a',
  'none',
  '-',
  '--',
]);

export function normalizeClosedReasonLabel(raw: string): string {
  let cleaned = (raw || '')
    .replace(/\b\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\b/g, ' ')
    .replace(/\([^)]*\)\s*$/g, ' ')
    .replace(/^[|\-:\s.,]+|[|\-:\s.,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const lower = cleaned.toLowerCase();
  if (/^not\s+in?t?e?r?e?s?t?e?d$/.test(lower)) return 'Not interested';
  if (/^(invalid\s*(phone\s*)?(no\.?|number)|number\s*invalid)$/.test(lower)) return 'Invalid number';
  if (/^(wrong\s*(phone\s*)?(no\.?|number))$/.test(lower)) return 'Wrong number';
  if (/^(no\s*phone(\s*number)?|no\s*number|missing\s*(phone|number))$/.test(lower)) return 'No phone number';
  if (/^(duplicate|dup|duplicate\s*(entry|lead)|repeat(\s*lead)?)$/.test(lower)) return 'Duplicate';
  if (/^(not\s*a\s*lead|spam|test\s*lead)$/.test(lower)) return 'Not a lead';

  if (cleaned.length > 60) {
    cleaned = `${cleaned.slice(0, 57).trimEnd()}...`;
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function classifyClosedReason(
  text: string,
  feedbackStatus: FeedbackStatus,
  hasPhone = true,
  sheetFeedback?: string | null
): ClosedReason | null {
  if (feedbackStatus !== 'NEGATIVE' && feedbackStatus !== 'INVALID_DUPLICATE') {
    return null;
  }

  // 1. Prefer explicit deciding value from the Sheet's Feedback / Remarks / Status column
  const fbTrimmed = (sheetFeedback || '').trim();
  if (fbTrimmed && !GENERIC_FEEDBACK_ONLY.has(fbTrimmed.toLowerCase())) {
    const fbLabel = normalizeClosedReasonLabel(fbTrimmed);
    if (fbLabel) return fbLabel;
  }

  // 2. Otherwise inspect the deciding follow-up note segment
  const rawSegments = (text || '')
    .split(/\s*\|\s*|\n+/)
    .map((s) => normalizeClosedReasonLabel(s))
    .filter((s) => s.length > 0 && !GENERIC_FEEDBACK_ONLY.has(s.toLowerCase()));
  const decidingNote = rawSegments.length > 0 ? rawSegments[rawSegments.length - 1] : '';

  if (!hasPhone && (!decidingNote || /missing\s*(phone|number|contact)|no\s*(phone|number)/i.test(decidingNote))) {
    return 'No phone number';
  }

  if (decidingNote) {
    return decidingNote;
  }

  if (!hasPhone) {
    return 'No phone number';
  }

  return feedbackStatus === 'INVALID_DUPLICATE' ? 'Invalid / Duplicate' : 'Not interested';
}

export interface ParsedNote {
  noteText: string;
  stage: number;
  counselorTag?: string;
  notedAt: Date;
}

export interface KeywordRules {
  positive?: string[];
  positiveConverted?: string[];
  negative?: string[];
  invalidDuplicate?: string[];
  msgNoReply?: string[];
  calledNoAnswer?: string[];
  answeredNoDecision?: string[];
}

export const DEFAULT_CONVERTED_KEYWORDS: string[] = [
  'converted',
  'enrolled',
  'enroled',
  'admitted',
  'admission done',
  'admission completed',
  'admission confirmed',
  'completed admission',
  'fee paid',
  'fees paid',
  'paid',
  'joined',
  'seat booked',
  'confirmed',
  'registered',
];

export const DEFAULT_KEYWORD_RULES: Required<Omit<KeywordRules, 'positiveConverted'>> = {
  positive: [
    'interested',
    'inerested',
    'intrested',
    'intersted',
    'will visit',
    'visiting',
    'visited',
    'visit scheduled',
    'scheduled visit',
    'campus visit',
    'school visit',
    'will come',
    'coming for visit',
    'coming to visit',
    'admission',
    'assessment',
    'positive',
    'registered',
    'confirmed',
    'hot lead',
    'warm lead',
    'application submitted',
    'ready to join',
    'ready to enroll',
    'ready for admission',
    'looking for admission',
    'want admission',
    'wants admission',
    'shortlisted',
    'accepted',
    'approved',
  ],
  negative: [
    'not interested',
    'not positive',
    'not looking',
    'no admission',
    'admission closed',
    'not visiting',
    "won't visit",
    'will not visit',
    'did not visit',
    "didn't visit",
    'visit cancelled',
    'visit canceled',
    'not confirmed',
    'unconfirmed',
    'not registered',
    'unregistered',
    'already admitted',
    'already enrolled',
    'already joined',
    'already registered',
    'no kids in the family',
    'dead lead',
    'dead',
    'cancelled',
    'canceled',
    'negative',
    'reject',
    'declined',
    'fees too high',
    'too expensive',
    'high fees',
    'registered in another',
    'another school',
    'other school',
    'lives far',
    'too far',
    'moved away',
    'relocated',
    'cannot serve',
    "can't serve",
    'do not contact',
    'do not call',
    "don't call",
    'no response (dead',
  ],
  invalidDuplicate: [
    'duplicate',
    'invalid number',
    'wrong number',
    'not a lead',
    'no phone',
    'missing number',
    'invalid',
    'repeat',
    'test lead',
  ],
  msgNoReply: [
    'no feedback from whatsapp',
    'sent a reminder',
    'welcome message',
    'poster sent',
    'email sent',
    'message sent',
    'whatsapp sent',
  ],
  calledNoAnswer: [
    'no answer',
    "didn't answer",
    'not answering',
    'incoming not available',
    'voice mail',
    'voicemail',
    'out of station',
    'not reachable',
    'busy',
    'phone closed',
    'not connecting',
    'switched off',
  ],
  answeredNoDecision: [
    'answered',
    'calls back',
    'call back',
    'callback',
    'call later',
    'planning for next year',
    'scholarship',
    'doubt',
    'sen child',
    'discuss with father',
    'thinking',
  ],
};

const DATE_REGEX = /(\b\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\b)/;
const COUNSELOR_TAG_REGEX = /\(([^)]+)\)\s*$/;

/**
 * Parses a date string like DD.MM.YYYY, DD/MM/YYYY, or YYYY-MM-DD into a valid Date.
 */
export function parseDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const match = dateStr.match(DATE_REGEX);
  if (!match) {
    const directDate = new Date(dateStr);
    return isNaN(directDate.getTime()) ? null : directDate;
  }

  const raw = match[1];
  const parts = raw.split(/[.\/-]/);

  if (parts.length === 3) {
    // Check if format is YYYY-MM-DD
    if (parts[0].length === 4) {
      const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      return isNaN(d.getTime()) ? null : d;
    }
    // Handle dates where p0 or p1 might be month/day
    let p0 = parseInt(parts[0], 10);
    let p1 = parseInt(parts[1], 10);
    let year = parseInt(parts[2], 10);
    if (year < 100) year += 2000;

    let day = p0;
    let month = p1 - 1;

    // If second number > 12, format MUST be MM/DD/YYYY (e.g. 11/13/2026)
    if (p1 > 12 && p0 <= 12) {
      day = p1;
      month = p0 - 1;
    } else if (p0 > 12 && p1 <= 12) {
      // Format is DD/MM/YYYY
      day = p0;
      month = p1 - 1;
    }

    const d = new Date(year, month, day);
    return isNaN(d.getTime()) ? null : d;
  }

  return null;
}

/**
 * Parses a free-text follow-up cell (which may contain multiple entries separated by pipes or newlines).
 */
export function parseFollowUpCell(cellContent: string | null | undefined, stage: number): ParsedNote[] {
  const text = (cellContent ?? '').toString().trim();
  if (!text || /^([\s\-_.–—*]+|n\/?a|none|nil|not\s*contacted|uncontacted)$/i.test(text)) {
    return [];
  }
  // Split on pipe or newline if multiple dated notes are present
  const rawSegments = text.split(/\s*\|\s*|\n+/).filter((s) => s.trim().length > 0);

  const parsedNotes: ParsedNote[] = [];
  let currentNoteText = '';
  let currentNotedAt: Date = new Date();
  let currentCounselorTag: string | undefined = undefined;

  for (const segment of rawSegments) {
    const trimmed = segment.trim();
    const dateMatch = trimmed.match(DATE_REGEX);

    if (dateMatch) {
      // If we already accumulated a note, flush it
      if (currentNoteText) {
        parsedNotes.push({
          noteText: currentNoteText.trim(),
          stage,
          counselorTag: currentCounselorTag,
          notedAt: currentNotedAt,
        });
        currentNoteText = '';
        currentCounselorTag = undefined;
      }

      const parsedD = parseDate(dateMatch[1]);
      if (parsedD) currentNotedAt = parsedD;

      // The rest of this segment might have notes
      const withoutDate = trimmed.replace(dateMatch[0], '').trim();
      if (withoutDate) {
        currentNoteText = withoutDate;
      }
    } else {
      if (currentNoteText) {
        currentNoteText += ' | ' + trimmed;
      } else {
        currentNoteText = trimmed;
      }
    }

    // Check if current text ends with (counselor_name)
    const counselorMatch = currentNoteText.match(COUNSELOR_TAG_REGEX);
    if (counselorMatch) {
      currentCounselorTag = counselorMatch[1].trim();
    }
  }

  if (currentNoteText) {
    parsedNotes.push({
      noteText: currentNoteText.trim(),
      stage,
      counselorTag: currentCounselorTag,
      notedAt: currentNotedAt,
    });
  }

  // If no date was found in the text, return the whole cell as one note with current date
  if (parsedNotes.length === 0 && text) {
    const counselorMatch = text.match(COUNSELOR_TAG_REGEX);
    parsedNotes.push({
      noteText: text,
      stage,
      counselorTag: counselorMatch ? counselorMatch[1].trim() : undefined,
      notedAt: new Date(),
    });
  }

  return parsedNotes;
}

const NEUTRAL_FEEDBACK_TOKENS = new Set([
  'created',
  'new',
  'new lead',
  'open',
  'na',
  'n/a',
  'none',
  'nil',
  '-',
  '--',
  '.',
  '0',
  'blank',
  'not contacted',
  'uncontacted',
  'fresh',
  'fresh lead',
  'to be contacted',
  'pending contact',
  'not called',
]);

const EXPLICIT_PENDING_STATUS_TOKENS = [
  'no response',
  'call later',
  'callback',
  'call back',
  'follow up',
  'follow-up',
  'followup',
  'pending',
  'in progress',
  'in communication',
  'contacted',
  'other',
  'no answer',
  'unreachable',
  'not reachable',
  'busy',
  'switched off',
  'voicemail',
  'voice mail',
];

function containsKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => text.includes(kw.toLowerCase()));
}

function resolvePendingSubstatus(
  content: string,
  rules: Required<KeywordRules>,
  fbLower = ''
): PendingSubstatus {
  if (containsKeyword(content, rules.calledNoAnswer)) {
    return 'CALLED_NO_ANSWER';
  }
  if (containsKeyword(content, rules.msgNoReply)) {
    return 'MSG_NO_REPLY';
  }
  if (containsKeyword(content, rules.answeredNoDecision)) {
    return 'ANSWERED_NO_DECISION';
  }
  if (fbLower.includes('no response') || fbLower.includes('no answer')) {
    return 'CALLED_NO_ANSWER';
  }
  return 'OTHER';
}

/**
 * Classifies feedback status and pending substatus from raw sheet feedback / Lead Status column and accumulated notes.
 * When the Lead Status / feedback column explicitly carries a recognized status (e.g. a sheet dropdown value),
 * that status takes precedence over free-text follow-up notes.
 */
export function classifyLeadStatus(
  sheetFeedback: string | null | undefined,
  allNotesText: string[],
  customRules?: KeywordRules | null,
  hasPhone = true,
  prioritizeSheetFeedback = true
): {
  feedbackStatus: FeedbackStatus;
  pendingSubstatus: PendingSubstatus | null;
  positiveSubstatus: PositiveSubstatus | null;
  closedReason: ClosedReason | null;
} {
  const rules: Required<KeywordRules> = {
    positive: [...(customRules?.positive || []), ...DEFAULT_KEYWORD_RULES.positive],
    positiveConverted: [...(customRules?.positiveConverted || []), ...DEFAULT_CONVERTED_KEYWORDS],
    negative: [...(customRules?.negative || []), ...DEFAULT_KEYWORD_RULES.negative],
    invalidDuplicate: [...(customRules?.invalidDuplicate || []), ...DEFAULT_KEYWORD_RULES.invalidDuplicate],
    msgNoReply: [...(customRules?.msgNoReply || []), ...DEFAULT_KEYWORD_RULES.msgNoReply],
    calledNoAnswer: [...(customRules?.calledNoAnswer || []), ...DEFAULT_KEYWORD_RULES.calledNoAnswer],
    answeredNoDecision: [...(customRules?.answeredNoDecision || []), ...DEFAULT_KEYWORD_RULES.answeredNoDecision],
  };

  const rawFbClean = (sheetFeedback || '').trim();
  const effectiveFeedback = NEUTRAL_FEEDBACK_TOKENS.has(rawFbClean.toLowerCase()) ? '' : rawFbClean;
  const fbLower = effectiveFeedback.replace(/\s+/g, ' ').toLowerCase();

  const notesJoined = allNotesText.join(' ').replace(/\s+/g, ' ').toLowerCase();
  const combinedContent = [fbLower, notesJoined].filter(Boolean).join(' ').trim();

  // If no meaningful feedback and zero notes -> NOT_CONTACTED
  if (!combinedContent) {
    return { feedbackStatus: 'NOT_CONTACTED', pendingSubstatus: null, positiveSubstatus: null, closedReason: null };
  }

  const fallbackNoteText = allNotesText.length > 0 ? allNotesText[allNotesText.length - 1] : combinedContent;

  // 1. Prioritize explicit Lead Status / dropdown values when present
  if (prioritizeSheetFeedback && fbLower) {
    if (containsKeyword(fbLower, rules.invalidDuplicate)) {
      return {
        feedbackStatus: 'INVALID_DUPLICATE',
        pendingSubstatus: null,
        positiveSubstatus: null,
        closedReason: classifyClosedReason(fallbackNoteText, 'INVALID_DUPLICATE', hasPhone, effectiveFeedback),
      };
    }

    if (containsKeyword(fbLower, rules.negative)) {
      return {
        feedbackStatus: 'NEGATIVE',
        pendingSubstatus: null,
        positiveSubstatus: null,
        closedReason: classifyClosedReason(fallbackNoteText, 'NEGATIVE', hasPhone, effectiveFeedback),
      };
    }

    if (containsKeyword(fbLower, rules.positiveConverted)) {
      return { feedbackStatus: 'POSITIVE', pendingSubstatus: null, positiveSubstatus: 'CONVERTED', closedReason: null };
    }

    if (containsKeyword(fbLower, rules.positive)) {
      const upgradedToConverted = containsKeyword(notesJoined, rules.positiveConverted);
      return {
        feedbackStatus: 'POSITIVE',
        pendingSubstatus: null,
        positiveSubstatus: upgradedToConverted ? 'CONVERTED' : 'INTERESTED',
        closedReason: null,
      };
    }

    if (EXPLICIT_PENDING_STATUS_TOKENS.some((tok) => fbLower.includes(tok))) {
      return {
        feedbackStatus: 'PENDING',
        pendingSubstatus: resolvePendingSubstatus(combinedContent, rules, fbLower),
        positiveSubstatus: null,
        closedReason: null,
      };
    }
  }

  // 2. Fallback classification across notes (and any unrecognized free-text feedback)
  if (containsKeyword(combinedContent, rules.invalidDuplicate)) {
    return {
      feedbackStatus: 'INVALID_DUPLICATE',
      pendingSubstatus: null,
      positiveSubstatus: null,
      closedReason: classifyClosedReason(fallbackNoteText, 'INVALID_DUPLICATE', hasPhone, effectiveFeedback),
    };
  }

  if (containsKeyword(combinedContent, rules.negative)) {
    return {
      feedbackStatus: 'NEGATIVE',
      pendingSubstatus: null,
      positiveSubstatus: null,
      closedReason: classifyClosedReason(fallbackNoteText, 'NEGATIVE', hasPhone, effectiveFeedback),
    };
  }

  const isDeferredNextYear = /\bnext\s+(?:academic\s+)?year\b/i.test(combinedContent);
  const sanitizedPositiveText = combinedContent.replace(/\b(unpaid|unconfirmed|unregistered)\b/gi, '');

  if (!isDeferredNextYear && containsKeyword(sanitizedPositiveText, rules.positiveConverted)) {
    return { feedbackStatus: 'POSITIVE', pendingSubstatus: null, positiveSubstatus: 'CONVERTED', closedReason: null };
  }

  if (!isDeferredNextYear && containsKeyword(sanitizedPositiveText, rules.positive)) {
    return { feedbackStatus: 'POSITIVE', pendingSubstatus: null, positiveSubstatus: 'INTERESTED', closedReason: null };
  }

  return {
    feedbackStatus: 'PENDING',
    pendingSubstatus: isDeferredNextYear ? 'ANSWERED_NO_DECISION' : resolvePendingSubstatus(combinedContent, rules, fbLower),
    positiveSubstatus: null,
    closedReason: null,
  };
}

