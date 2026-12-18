import type { DayOfWeek, DetectedSessionType, ParsedTimetableRecord } from '@/types/domain';

const DAY_PATTERNS: readonly { regex: RegExp; day: DayOfWeek; label: string }[] = [
  { regex: /\b(mon|monday)\b/i, day: 1, label: 'Monday' },
  { regex: /\b(tue|tues|tuesday)\b/i, day: 2, label: 'Tuesday' },
  { regex: /\b(wed|wednesday)\b/i, day: 3, label: 'Wednesday' },
  { regex: /\b(thu|thur|thurs|thursday)\b/i, day: 4, label: 'Thursday' },
  { regex: /\b(fri|friday)\b/i, day: 5, label: 'Friday' },
  { regex: /\b(sat|saturday)\b/i, day: 6, label: 'Saturday' },
  { regex: /\b(sun|sunday)\b/i, day: 0, label: 'Sunday' },
];

const BREAK_CELL_REGEX = /\b(lunch|break|recess|holiday|free)\b/i;

const TIME_RANGE_REGEX =
  /(\d{1,2})[:.](\d{2})\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?/i;

const SUBJECT_CODE_REGEX = /\b([A-Z]{2,5}[-\s]?\d{2,4}[A-Z]?|\d{2}[A-Z]{2,4}\d{2,4})\b/;
const DIVISION_REGEX = /\b(?:div(?:ision)?)\s*[-:.]?\s*([A-Z0-9]{1,6})\b/i;
const BATCH_LIST_PATTERN =
  '(?:\\d{1,2}[A-Z]-?\\d{1,2}|[A-Z]-?\\d{1,2})(?:\\s*[,/&+]\\s*(?:\\d{1,2}[A-Z]-?\\d{1,2}|[A-Z]-?\\d{1,2}))*';
const BATCH_REGEX = new RegExp(
  `\\b(?:batch)\\s*[-:.]?\\s*([A-Z0-9-]{1,8}(?:\\s*[,/&+]\\s*[A-Z0-9-]{1,8})*)\\b|\\b(${BATCH_LIST_PATTERN})\\b`,
  'i',
);
const ROOM_REGEX =
  /\b(?:room|rm|lh|cr|lab|hall)\s*[-:.]?\s*([A-Z0-9-]{1,10})\b|\b([A-Z]{1,3}-\d{2,4})\b/i;

export interface ParsedTimeRange {
  startTime: string;
  endTime: string;
  ambiguous: boolean;
}

export function detectDayOfWeek(text: string): { day: DayOfWeek; label: string } | null {
  for (const entry of DAY_PATTERNS) {
    if (entry.regex.test(text)) {
      return { day: entry.day, label: entry.label };
    }
  }
  return null;
}

function to24Hour(hour: number, minute: number, meridiem?: string): string | null {
  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) return null;

  let normalizedHour = hour;
  const mer = meridiem?.toLowerCase();

  if (mer === 'pm' && normalizedHour < 12) {
    normalizedHour += 12;
  } else if (mer === 'am' && normalizedHour === 12) {
    normalizedHour = 0;
  }

  return `${String(normalizedHour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function detectTimeRange(text: string): ParsedTimeRange | null {
  const match = TIME_RANGE_REGEX.exec(text);
  if (!match) return null;

  const startHour = Number(match[1]);
  const startMin = Number(match[2]);
  const startMer = match[3];
  const endHour = Number(match[4]);
  const endMin = Number(match[5]);
  const endMer = match[6] ?? startMer;

  let inferredStartMer = startMer;
  let inferredEndMer = endMer;
  let ambiguous = false;

  if (!startMer && !match[6]) {
    if (startHour >= 1 && startHour <= 6) {
      inferredStartMer = 'pm';
      inferredEndMer = 'pm';
      ambiguous = true;
    } else if (endHour >= 1 && endHour <= 6 && startHour >= 11) {
      inferredEndMer = 'pm';
      ambiguous = true;
    }
  }

  const startTime = to24Hour(startHour, startMin, inferredStartMer);
  const endTime = to24Hour(endHour, endMin, inferredEndMer);
  if (!startTime || !endTime) return null;

  return { startTime, endTime, ambiguous };
}

export function detectSessionType(text: string): DetectedSessionType {
  if (/\b(?:practical|lab\d*|pr|workshop)\b|\(\s*(?:p|pr|lab)\s*\)/i.test(text)) return 'practical';
  if (/\b(tutorial|tut)\b/i.test(text)) return 'tutorial';
  if (/\b(theory|lecture|lec|th)\b/i.test(text)) return 'theory';
  return 'unknown';
}

export function detectDivisionAndBatch(text: string): {
  division: string | null;
  batch: string | null;
} {
  const sanitized = text
    .replace(TIME_RANGE_REGEX, ' ')
    .replace(ROOM_REGEX, ' ')
    .replace(SUBJECT_CODE_REGEX, ' ');
  const divMatch = DIVISION_REGEX.exec(sanitized);
  const batchMatch = BATCH_REGEX.exec(sanitized);
  const division = divMatch?.[1] ? divMatch[1].toUpperCase() : null;
  const rawBatch = batchMatch?.[1] ?? batchMatch?.[2] ?? null;
  const batch = rawBatch
    ? rawBatch
        .split(/\s*[,/&+]\s*/)
        .map((token) => token.trim().replace(/-/g, '').toUpperCase())
        .filter(Boolean)
        .join('/')
    : null;
  return { division, batch };
}

export function detectRoom(text: string): string | null {
  const match = ROOM_REGEX.exec(text);
  return match ? (match[0] ?? '').trim() : null;
}

export function detectSubjectCodeAndName(text: string): {
  subjectCode: string | null;
  subjectName: string | null;
} {
  let working = text
    .replace(TIME_RANGE_REGEX, ' ')
    .replace(DIVISION_REGEX, ' ')
    .replace(BATCH_REGEX, ' ')
    .replace(ROOM_REGEX, ' ');

  for (const dayPattern of DAY_PATTERNS) {
    working = working.replace(dayPattern.regex, ' ');
  }

  working = working.replace(
    /\b(theory|practical|lab|tutorial|tut|lecture|lec|th|pr|day|days|time|timing|timings|slot|period|subject|course)\b/gi,
    ' ',
  );

  const codeMatch = SUBJECT_CODE_REGEX.exec(working);
  const subjectCode = codeMatch?.[1] ? codeMatch[1].replace(/\s+/g, '').toUpperCase() : null;
  if (codeMatch) {
    working = working.replace(codeMatch[0], ' ');
  }

  const cleanedName = working
    .replace(/[|()[\]{}•,:/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    subjectCode,
    subjectName: cleanedName.length >= 2 ? cleanedName : null,
  };
}

const MAX_TIMETABLE_INPUT_CHARS = 100_000;
const MAX_TIMETABLE_LINES = 500;

function sanitizeTimetableField(value: string, maxLen: number): string {
  const withoutControlChars = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  // Neutralize spreadsheet/CSV formula injection prefixes (=, +, @, or leading -expr)
  const neutralized = /^[=+@]/.test(withoutControlChars) || /^-\s*[A-Za-z(]/.test(withoutControlChars)
    ? `'${withoutControlChars}`
    : withoutControlChars;
  return neutralized.slice(0, maxLen);
}

function buildRecord(params: {
  id: string;
  day: { day: DayOfWeek; label: string } | null;
  timeRange: ParsedTimeRange | null;
  rawText: string;
}): ParsedTimetableRecord {
  const warnings: string[] = [];
  const { subjectCode, subjectName } = detectSubjectCodeAndName(params.rawText);
  const { division, batch } = detectDivisionAndBatch(params.rawText);
  const detectedType = detectSessionType(params.rawText);
  const sessionType: DetectedSessionType =
    detectedType !== 'unknown'
      ? detectedType
      : batch
        ? 'practical'
        : 'theory';
  const room = detectRoom(params.rawText);

  if (!params.day) warnings.push('Day of week missing; please select.');
  if (!params.timeRange) warnings.push('Time range missing or unreadable.');
  else if (params.timeRange.ambiguous) warnings.push('Verify 24-hour time conversion.');
  if (!subjectName && !subjectCode) warnings.push('Subject name/code missing.');
  else if (!subjectName) warnings.push('Only subject code detected; verify subject name.');

  let confidence = 90;
  if (!params.day) confidence -= 22;
  if (!params.timeRange) confidence -= 22;
  if (!subjectName && !subjectCode) confidence -= 25;
  if (detectedType === 'unknown') confidence -= 6;
  confidence = Math.max(20, Math.min(99, Math.round(confidence)));

  const safeCode = subjectCode ? sanitizeTimetableField(subjectCode, 48) : null;
  const safeName = subjectName ? sanitizeTimetableField(subjectName, 180) : null;
  const safeRoom = room ? sanitizeTimetableField(room, 80) : null;
  const safeRaw = sanitizeTimetableField(params.rawText, 500);

  return {
    id: params.id,
    dayOfWeek: params.day?.day ?? null,
    dayLabel: params.day?.label,
    startTime: params.timeRange?.startTime ?? null,
    endTime: params.timeRange?.endTime ?? null,
    subjectCode: safeCode,
    subjectName: safeName,
    sessionType,
    division,
    batch,
    room: safeRoom,
    faculty: null,
    rawText: safeRaw,
    confidence,
    warnings,
    needsReview: warnings.length > 0 || confidence < 75,
  };
}

export function parseTimetableText(input: string): {
  records: ParsedTimetableRecord[];
  warnings: string[];
  overallConfidence: number;
} {
  const warnings: string[] = [];
  let boundedInput = typeof input === 'string' ? input : '';
  if (boundedInput.length > MAX_TIMETABLE_INPUT_CHARS) {
    boundedInput = boundedInput.slice(0, MAX_TIMETABLE_INPUT_CHARS);
    warnings.push(`Timetable input exceeded ${MAX_TIMETABLE_INPUT_CHARS.toLocaleString()} characters and was truncated.`);
  }

  const allLines = boundedInput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lines = allLines.slice(0, MAX_TIMETABLE_LINES);
  if (allLines.length > MAX_TIMETABLE_LINES) {
    warnings.push(`Timetable input exceeded ${MAX_TIMETABLE_LINES} lines; only the first ${MAX_TIMETABLE_LINES} lines were parsed.`);
  }

  const records: ParsedTimetableRecord[] = [];
  let currentDay: { day: DayOfWeek; label: string } | null = null;
  let counter = 1;

  for (const line of lines) {
    if (BREAK_CELL_REGEX.test(line)) continue;

    const lineDay = detectDayOfWeek(line);
    const timeRange = detectTimeRange(line);

    if (lineDay && !timeRange && line.split(/\s+/).length <= 3) {
      currentDay = lineDay;
      continue;
    }

    const effectiveDay = lineDay ?? currentDay;
    if (effectiveDay || timeRange) {
      records.push(
        buildRecord({
          id: `parsed-${counter++}`,
          day: effectiveDay,
          timeRange,
          rawText: line,
        }),
      );
    }
  }

  if (records.length === 0) {
    warnings.push('No timetable rows detected. Try lines like: "Mon 09:00-10:00 CS301 Operating Systems LH-201".');
  }

  const flagged = records.filter((r) => r.needsReview).length;
  if (flagged > 0) {
    warnings.push(`${flagged} ${flagged === 1 ? 'entry needs' : 'entries need'} quick verification.`);
  }

  const overallConfidence =
    records.length > 0
      ? Math.round(records.reduce((sum, r) => sum + r.confidence, 0) / records.length)
      : 0;

  return { records, warnings, overallConfidence };
}
