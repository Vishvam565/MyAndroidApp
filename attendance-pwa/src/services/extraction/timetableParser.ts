import type {
  DayOfWeek,
  DetectedSessionType,
  ExtractedTableGrid,
  ParsedTimetableRecord,
} from '@/types';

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
const BATCH_REGEX = /\b(?:batch)\s*[-:.]?\s*([A-Z0-9]{1,6})\b|\b([A-Z]\d)\b/i;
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
  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) {
    return null;
  }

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
  if (!match) {
    return null;
  }

  const startHour = Number(match[1]);
  const startMin = Number(match[2]);
  const startMer = match[3];
  const endHour = Number(match[4]);
  const endMin = Number(match[5]);
  const endMer = match[6] ?? startMer;

  // Heuristic for college timetables omitting AM/PM (e.g. 01:30 - 02:30 afternoon)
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

  if (!startTime || !endTime) {
    return null;
  }

  return { startTime, endTime, ambiguous };
}

export function detectSessionType(text: string): DetectedSessionType {
  if (/\b(practical|lab|pr|workshop)\b/i.test(text)) {
    return 'practical';
  }
  if (/\b(tutorial|tut)\b/i.test(text)) {
    return 'tutorial';
  }
  if (/\b(theory|lecture|lec|th)\b/i.test(text)) {
    return 'theory';
  }
  return 'unknown';
}

export function detectDivisionAndBatch(text: string): {
  division: string | null;
  batch: string | null;
} {
  const divMatch = DIVISION_REGEX.exec(text);
  const batchMatch = BATCH_REGEX.exec(text);

  const division = divMatch?.[1] ? divMatch[1].toUpperCase() : null;
  const rawBatch = batchMatch?.[1] ?? batchMatch?.[2] ?? null;
  const batch = rawBatch ? rawBatch.toUpperCase() : null;

  return { division, batch };
}

export function detectRoom(text: string): string | null {
  const match = ROOM_REGEX.exec(text);
  if (!match) {
    return null;
  }
  return (match[0] ?? '').trim();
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

  const subjectName = cleanedName.length >= 2 ? cleanedName : null;

  return { subjectCode, subjectName };
}

export interface TimetableParseOutput {
  records: ParsedTimetableRecord[];
  warnings: string[];
  overallConfidence: number;
}

function buildRecord(params: {
  id: string;
  pageNumber: number;
  day: { day: DayOfWeek; label: string } | null;
  timeRange: ParsedTimeRange | null;
  rawText: string;
  baseConfidence?: number;
  defaultDivision?: string | null;
  defaultBatch?: string | null;
}): ParsedTimetableRecord {
  const warnings: string[] = [];
  const { subjectCode, subjectName } = detectSubjectCodeAndName(params.rawText);
  const sessionType = detectSessionType(params.rawText);
  const { division, batch } = detectDivisionAndBatch(params.rawText);
  const room = detectRoom(params.rawText);

  if (!params.day) {
    warnings.push('Day of week could not be detected; please assign manually.');
  }
  if (!params.timeRange) {
    warnings.push('Lecture start and end time missing or unreadable.');
  } else if (params.timeRange.ambiguous) {
    warnings.push('AM/PM omitted in source; verify 24-hour time conversion.');
  }
  if (!subjectName && !subjectCode) {
    warnings.push('Subject name/code could not be identified without guessing.');
  } else if (!subjectName) {
    warnings.push('Only subject code detected; verify full subject name.');
  }
  if (sessionType === 'unknown') {
    warnings.push('Session type (Theory/Practical) not explicitly stated.');
  }

  let confidence = params.baseConfidence ?? 88;
  if (!params.day) confidence -= 20;
  if (!params.timeRange) confidence -= 20;
  if (!subjectName && !subjectCode) confidence -= 25;
  if (sessionType === 'unknown') confidence -= 8;
  confidence = Math.max(15, Math.min(99, Math.round(confidence)));

  return {
    id: params.id,
    pageNumber: params.pageNumber,
    dayOfWeek: params.day?.day ?? null,
    dayLabel: params.day?.label,
    startTime: params.timeRange?.startTime ?? null,
    endTime: params.timeRange?.endTime ?? null,
    subjectCode,
    subjectName,
    sessionType,
    division: division ?? params.defaultDivision ?? null,
    batch: batch ?? params.defaultBatch ?? null,
    room,
    faculty: null,
    rawText: params.rawText.trim(),
    confidence,
    warnings,
    needsReview: warnings.length > 0 || confidence < 75,
  };
}

export function parseTimetableGrids(
  grids: readonly ExtractedTableGrid[],
  fallbackText?: string,
): TimetableParseOutput {
  const records: ParsedTimetableRecord[] = [];
  const globalWarnings: string[] = [];
  let recordCounter = 1;

  for (const grid of grids) {
    // Detect global Division / Batch header lines above table if present
    let headerDivision: string | null = null;
    let headerBatch: string | null = null;
    for (const row of grid.rows.slice(0, 3)) {
      const joined = row.join(' ');
      const meta = detectDivisionAndBatch(joined);
      if (meta.division && !headerDivision) headerDivision = meta.division;
      if (meta.batch && !headerBatch) headerBatch = meta.batch;
    }

    // Strategy 1: Header row with Day columns (e.g. Time | Mon | Tue | Wed...)
    let dayHeaderRowIdx = -1;
    const colToDay = new Map<number, { day: DayOfWeek; label: string }>();

    for (let r = 0; r < Math.min(grid.rows.length, 6); r += 1) {
      const row = grid.rows[r] ?? [];
      const nonEmptyCount = row.filter((cell) => cell.trim().length > 0).length;
      const found = new Map<number, { day: DayOfWeek; label: string }>();
      for (let c = 0; c < row.length; c += 1) {
        const dayMatch = detectDayOfWeek(row[c] ?? '');
        if (dayMatch) {
          found.set(c, dayMatch);
        }
      }
      if (
        found.size >= 2 ||
        (found.size === 1 && nonEmptyCount === 1 && r < grid.rows.length - 1)
      ) {
        dayHeaderRowIdx = r;
        for (const [col, day] of found.entries()) {
          colToDay.set(col, day);
        }
        break;
      }
    }

    if (dayHeaderRowIdx >= 0) {
      for (let r = dayHeaderRowIdx + 1; r < grid.rows.length; r += 1) {
        const row = grid.rows[r] ?? [];
        const rowText = row.join(' ');
        if (!rowText.trim() || BREAK_CELL_REGEX.test(rowText)) {
          continue;
        }

        const rowTime = detectTimeRange(row[0] ?? '') ?? detectTimeRange(rowText);

        for (let c = 0; c < row.length; c += 1) {
          const cellText = (row[c] ?? '').trim();
          const colDay = colToDay.get(c) ?? null;
          if (!colDay || !cellText || BREAK_CELL_REGEX.test(cellText)) {
            continue;
          }

          const cellTime = detectTimeRange(cellText) ?? rowTime;
          const cellBoxConf = grid.rowBoxes[r]?.[c]?.confidence;

          records.push(
            buildRecord({
              id: `draft-${grid.pageNumber}-${recordCounter++}`,
              pageNumber: grid.pageNumber,
              day: colDay,
              timeRange: cellTime,
              rawText: cellText,
              baseConfidence: cellBoxConf ?? (grid.source === 'pdf-text' ? 92 : 76),
              defaultDivision: headerDivision,
              defaultBatch: headerBatch,
            }),
          );
        }
      }
      continue;
    }

    // Strategy 2: Header row with Time columns (e.g. Day | 09:00-10:00 | 10:00-11:00...)
    let timeHeaderRowIdx = -1;
    const colToTime = new Map<number, ParsedTimeRange>();

    for (let r = 0; r < Math.min(grid.rows.length, 6); r += 1) {
      const row = grid.rows[r] ?? [];
      const found = new Map<number, ParsedTimeRange>();
      for (let c = 0; c < row.length; c += 1) {
        const t = detectTimeRange(row[c] ?? '');
        if (t) {
          found.set(c, t);
        }
      }
      const nextRowHasDay = grid.rows
        .slice(r + 1)
        .some((nextRow) => Boolean(detectDayOfWeek(nextRow[0] ?? '')));
      if (found.size >= 2 || (found.size === 1 && nextRowHasDay)) {
        timeHeaderRowIdx = r;
        for (const [col, t] of found.entries()) {
          colToTime.set(col, t);
        }
        break;
      }
    }

    if (timeHeaderRowIdx >= 0) {
      for (let r = timeHeaderRowIdx + 1; r < grid.rows.length; r += 1) {
        const row = grid.rows[r] ?? [];
        const rowDay = detectDayOfWeek(row[0] ?? '') ?? detectDayOfWeek(row.join(' '));
        if (!rowDay) {
          continue;
        }

        for (let c = 1; c < row.length; c += 1) {
          const cellText = (row[c] ?? '').trim();
          if (!cellText || BREAK_CELL_REGEX.test(cellText)) {
            continue;
          }
          const colTime = colToTime.get(c) ?? detectTimeRange(cellText);
          records.push(
            buildRecord({
              id: `draft-${grid.pageNumber}-${recordCounter++}`,
              pageNumber: grid.pageNumber,
              day: rowDay,
              timeRange: colTime,
              rawText: cellText,
              baseConfidence: grid.source === 'pdf-text' ? 90 : 75,
              defaultDivision: headerDivision,
              defaultBatch: headerBatch,
            }),
          );
        }
      }
      continue;
    }

    // Strategy 3: Row-per-lecture semi-structured table or text rows
    for (let r = 0; r < grid.rows.length; r += 1) {
      const rowText = (grid.rows[r] ?? []).join(' ').trim();
      if (!rowText || BREAK_CELL_REGEX.test(rowText)) {
        continue;
      }

      const day = detectDayOfWeek(rowText);
      const timeRange = detectTimeRange(rowText);
      const subject = detectSubjectCodeAndName(rowText);

      // Only treat as a candidate lecture row if at least two timetable signals are present
      const signalCount =
        (day ? 1 : 0) + (timeRange ? 1 : 0) + (subject.subjectCode || subject.subjectName ? 1 : 0);
      if (signalCount >= 2 && (day || timeRange)) {
        records.push(
          buildRecord({
            id: `draft-${grid.pageNumber}-${recordCounter++}`,
            pageNumber: grid.pageNumber,
            day,
            timeRange,
            rawText: rowText,
            baseConfidence: grid.source === 'pdf-text' ? 84 : 70,
            defaultDivision: headerDivision,
            defaultBatch: headerBatch,
          }),
        );
      }
    }
  }

  // Fallback line parser if bounding-box grids produced 0 records
  if (records.length === 0 && fallbackText?.trim()) {
    const lines = fallbackText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (BREAK_CELL_REGEX.test(line)) continue;
      const day = detectDayOfWeek(line);
      const timeRange = detectTimeRange(line);
      if (day || timeRange) {
        records.push(
          buildRecord({
            id: `draft-1-${recordCounter++}`,
            pageNumber: 1,
            day,
            timeRange,
            rawText: line,
            baseConfidence: 64,
          }),
        );
      }
    }
  }

  if (records.length === 0) {
    globalWarnings.push(
      'No structured timetable entries could be automatically parsed. Use manual correction on the verification screen to add lectures.',
    );
  }

  const flaggedCount = records.filter((r) => r.needsReview).length;
  if (flaggedCount > 0) {
    globalWarnings.push(
      `${flaggedCount} extracted ${flaggedCount === 1 ? 'entry has' : 'entries have'} missing or uncertain fields and must be reviewed before activation.`,
    );
  }

  const overallConfidence =
    records.length > 0
      ? Math.round(records.reduce((sum, r) => sum + r.confidence, 0) / records.length)
      : 0;

  return {
    records,
    warnings: globalWarnings,
    overallConfidence,
  };
}
