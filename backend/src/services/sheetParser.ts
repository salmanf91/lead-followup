import { FeedbackStatus, PendingSubstatus, PositiveSubstatus, ClosedReason } from '../types/index.js';

export const CLOSED_REASON_DEFINITIONS: Array<{ key: ClosedReason; label: string }> = [
  { key: 'NOT_INTERESTED', label: 'Not interested' },
  { key: 'FEES_TOO_HIGH', label: 'Fees too high' },
  { key: 'REGISTERED_ELSEWHERE', label: 'Registered in another school' },
  { key: 'LIVES_FAR_OR_MOVED', label: 'Lives far or moved' },
  { key: 'CANNOT_SERVE', label: 'School cannot serve' },
  { key: 'DO_NOT_CONTACT', label: 'Do not contact' },
  { key: 'NO_RESPONSE_DEAD', label: 'No response (dead lead)' },
  { key: 'INVALID_NUMBER', label: 'Invalid number' },
  { key: 'NOT_A_LEAD', label: 'Not a lead' },
  { key: 'NO_PHONE_NUMBER', label: 'No phone number' },
  { key: 'DUPLICATE_OR_REPEAT', label: 'Duplicate or repeat' },
];

export const VALID_CLOSED_REASONS = CLOSED_REASON_DEFINITIONS.map((d) => d.key);

export function classifyClosedReason(
  text: string,
  feedbackStatus: FeedbackStatus,
  hasPhone = true
): ClosedReason | null {
  if (feedbackStatus !== 'NEGATIVE' && feedbackStatus !== 'INVALID_DUPLICATE') {
    return null;
  }

  const lower = (text || '').toLowerCase();

  if (/(fees?\s*too\s*high|high\s*fees?|too\s*expensive|expensive|budget|can'?t\s*afford|cannot\s*afford|tuition)/i.test(lower)) {
    return 'FEES_TOO_HIGH';
  }
  if (/(another\s*school|other\s*school|registered\s*in\s*another|joined\s*another|already\s*joined|admitted\s*elsewhere|enrolled\s*elsewhere)/i.test(lower)) {
    return 'REGISTERED_ELSEWHERE';
  }
  if (/(lives?\s*far|too\s*far|distance|far\s*away|relocat|moved\s*(away|out|to)?|shifted|transport)/i.test(lower)) {
    return 'LIVES_FAR_OR_MOVED';
  }
  if (/(cannot\s*serve|can'?t\s*serve|seats?\s*full|no\s*seat|no\s*vacancy|not\s*eligible|age\s*criteria|grade\s*not\s*available)/i.test(lower)) {
    return 'CANNOT_SERVE';
  }
  if (/(do\s*not\s*contact|don'?t\s*contact|do\s*not\s*call|don'?t\s*call|\bdnd\b|stop\s*(call|contact|messag)|blocked)/i.test(lower)) {
    return 'DO_NOT_CONTACT';
  }
  if (/(no\s*phone(\s*number)?|no\s*number|missing\s*(phone|number)|without\s*phone)/i.test(lower) || !hasPhone) {
    return 'NO_PHONE_NUMBER';
  }
  if (/(invalid\s*(phone\s*)?number|wrong\s*number|incorrect\s*number|not\s*in\s*service|out\s*of\s*service|does\s*not\s*exist|fake\s*number|number\s*invalid)/i.test(lower)) {
    return 'INVALID_NUMBER';
  }
  if (/(duplicate|repeat|double\s*entry|already\s*exists|same\s*number)/i.test(lower)) {
    return 'DUPLICATE_OR_REPEAT';
  }
  if (/(not\s*a\s*lead|test\s*lead|spam|mistake|accidentally|never\s*applied|did\s*not\s*apply|didn'?t\s*apply|no\s*kids|no\s*child)/i.test(lower)) {
    return 'NOT_A_LEAD';
  }
  if (/(dead\s*lead|\bdead\b|no\s*response|never\s*responded|unresponsive)/i.test(lower)) {
    return 'NO_RESPONSE_DEAD';
  }

  return feedbackStatus === 'INVALID_DUPLICATE' ? 'DUPLICATE_OR_REPEAT' : 'NOT_INTERESTED';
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
    'will visit',
    'visiting',
    'visited',
    'admission',
    'assessment',
    'positive',
    'registered',
    'confirmed',
  ],
  negative: [
    'not interested',
    'not looking',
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
    'no response',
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
  if (!cellContent || !cellContent.toString().trim()) {
    return [];
  }

  const text = cellContent.toString().trim();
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

/**
 * Classifies feedback status and pending substatus from raw sheet feedback column and accumulated notes.
 */
export function classifyLeadStatus(
  sheetFeedback: string | null | undefined,
  allNotesText: string[],
  customRules?: KeywordRules | null,
  hasPhone = true
): {
  feedbackStatus: FeedbackStatus;
  pendingSubstatus: PendingSubstatus | null;
  positiveSubstatus: PositiveSubstatus | null;
  closedReason: ClosedReason | null;
} {
  const rules = {
    positive: [...(customRules?.positive || []), ...DEFAULT_KEYWORD_RULES.positive],
    positiveConverted: [...(customRules?.positiveConverted || []), ...DEFAULT_CONVERTED_KEYWORDS],
    negative: [...(customRules?.negative || []), ...DEFAULT_KEYWORD_RULES.negative],
    invalidDuplicate: [...(customRules?.invalidDuplicate || []), ...DEFAULT_KEYWORD_RULES.invalidDuplicate],
    msgNoReply: [...(customRules?.msgNoReply || []), ...DEFAULT_KEYWORD_RULES.msgNoReply],
    calledNoAnswer: [...(customRules?.calledNoAnswer || []), ...DEFAULT_KEYWORD_RULES.calledNoAnswer],
    answeredNoDecision: [...(customRules?.answeredNoDecision || []), ...DEFAULT_KEYWORD_RULES.answeredNoDecision],
  };

  const rawFbClean = (sheetFeedback || '').trim();
  const NEUTRAL_FEEDBACK_TOKENS = new Set(['created', 'new', 'open', 'na', 'n/a', 'none', '-', '--']);
  const effectiveFeedback = NEUTRAL_FEEDBACK_TOKENS.has(rawFbClean.toLowerCase()) ? '' : rawFbClean;

  const combinedContent = [effectiveFeedback, ...allNotesText]
    .join(' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();

  // If no meaningful feedback and zero notes -> NOT_CONTACTED
  if (!combinedContent.trim()) {
    return { feedbackStatus: 'NOT_CONTACTED', pendingSubstatus: null, positiveSubstatus: null, closedReason: null };
  }

  // 1. Check for INVALID_DUPLICATE
  for (const kw of rules.invalidDuplicate) {
    if (combinedContent.includes(kw.toLowerCase())) {
      return {
        feedbackStatus: 'INVALID_DUPLICATE',
        pendingSubstatus: null,
        positiveSubstatus: null,
        closedReason: classifyClosedReason(combinedContent, 'INVALID_DUPLICATE', hasPhone),
      };
    }
  }

  // 2. Check for NEGATIVE (Negative check before positive to avoid "not interested" matching "interested")
  for (const kw of rules.negative) {
    if (combinedContent.includes(kw.toLowerCase())) {
      return {
        feedbackStatus: 'NEGATIVE',
        pendingSubstatus: null,
        positiveSubstatus: null,
        closedReason: classifyClosedReason(combinedContent, 'NEGATIVE', hasPhone),
      };
    }
  }

  // 3. Check for POSITIVE (distinguishing Converted vs Interested)
  for (const kw of rules.positiveConverted) {
    if (combinedContent.includes(kw.toLowerCase())) {
      return { feedbackStatus: 'POSITIVE', pendingSubstatus: null, positiveSubstatus: 'CONVERTED', closedReason: null };
    }
  }

  for (const kw of rules.positive) {
    if (combinedContent.includes(kw.toLowerCase())) {
      return { feedbackStatus: 'POSITIVE', pendingSubstatus: null, positiveSubstatus: 'INTERESTED', closedReason: null };
    }
  }

  // 4. Default to PENDING if notes or feedback exist but no clear positive/negative
  // Now classify pending substatus
  let substatus: PendingSubstatus = 'OTHER';

  for (const kw of rules.calledNoAnswer) {
    if (combinedContent.includes(kw.toLowerCase())) {
      substatus = 'CALLED_NO_ANSWER';
      break;
    }
  }

  if (substatus === 'OTHER') {
    for (const kw of rules.msgNoReply) {
      if (combinedContent.includes(kw.toLowerCase())) {
        substatus = 'MSG_NO_REPLY';
        break;
      }
    }
  }

  if (substatus === 'OTHER') {
    for (const kw of rules.answeredNoDecision) {
      if (combinedContent.includes(kw.toLowerCase())) {
        substatus = 'ANSWERED_NO_DECISION';
        break;
      }
    }
  }

  return { feedbackStatus: 'PENDING', pendingSubstatus: substatus, positiveSubstatus: null, closedReason: null };
}

