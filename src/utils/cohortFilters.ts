import type {
  ISODateString,
  Semester,
  SlotType,
  TimetableSlot,
} from "../types/domain";

export interface ScheduleFilterOptions {
  division?: string;
  batch?: string;
}

export function normalizeSlotType(value: string | null | undefined): SlotType {
  const normalized = (value ?? "").trim().toLowerCase();
  if (
    normalized === "lab" ||
    normalized === "practical" ||
    normalized === "pr" ||
    normalized === "workshop"
  ) {
    return "lab";
  }
  if (normalized === "tutorial" || normalized === "tut") {
    return "tutorial";
  }
  if (normalized === "activity" || normalized === "act") {
    return "activity";
  }
  return "lecture";
}

export function formatSlotTypeLabel(slotType: SlotType | undefined): string {
  if (slotType === "lab") return "Practical / Lab";
  if (slotType === "tutorial") return "Tutorial";
  if (slotType === "activity") return "Activity";
  return "Theory";
}

export function cleanCohortToken(raw: string, kind: "division" | "batch"): string {
  const trimmed = raw.trim().toUpperCase();
  const strippedPrefix =
    kind === "division"
      ? trimmed.replace(/^(?:DIVISION|DIV)\s*[-:.]?\s*/i, "")
      : trimmed.replace(/^(?:BATCH|GROUP|GRP)\s*[-:.]?\s*/i, "");
  return strippedPrefix.replace(/[\s_-]+/g, "");
}

export function splitCohortTokens(
  value: string | undefined | null,
  kind: "division" | "batch",
): string[] {
  if (!value) return [];
  return value
    .split(/[/,&+|]+/)
    .map((part) => cleanCohortToken(part, kind))
    .filter(Boolean);
}

export function normalizeMultiBatchInput(value: string | undefined | null): string | null {
  const tokens = splitCohortTokens(value, "batch");
  if (tokens.length === 0) return null;
  const deduped: string[] = [];
  for (const tok of tokens) {
    if (!deduped.includes(tok)) {
      deduped.push(tok);
    }
  }
  return deduped.join("/");
}

function splitBatchPrefixDigits(
  token: string,
): { digits: string; core: string } | null {
  const withPrefix = /^(\d{1,2})([A-Z]+\d+[A-Z]?)$/.exec(token);
  if (withPrefix) {
    return { digits: withPrefix[1]!, core: withPrefix[2]! };
  }
  const coreOnly = /^([A-Z]+\d+[A-Z]?)$/.exec(token);
  if (coreOnly) {
    return { digits: "", core: coreOnly[1]! };
  }
  return null;
}

export function batchTokenMatches(
  slotToken: string,
  filterToken: string,
  divisionContext: string,
): boolean {
  if (slotToken === "ALL" || filterToken === "ALL") return true;
  if (slotToken === filterToken) return true;

  const slotParts = splitBatchPrefixDigits(slotToken);
  const filterParts = splitBatchPrefixDigits(filterToken);

  if (slotParts && filterParts && slotParts.core === filterParts.core) {
    if (
      slotParts.digits === filterParts.digits ||
      slotParts.digits === "" ||
      filterParts.digits === ""
    ) {
      return true;
    }
  }

  if (divisionContext) {
    if (
      /^\d{1,2}$/.test(filterToken) &&
      (slotToken === `${divisionContext}${filterToken}` ||
        slotParts?.core === `${divisionContext}${filterToken}`)
    ) {
      return true;
    }
    if (
      /^\d{1,2}$/.test(slotToken) &&
      (filterToken === `${divisionContext}${slotToken}` ||
        filterParts?.core === `${divisionContext}${slotToken}`)
    ) {
      return true;
    }
  }

  return false;
}

export function slotMatchesCohortFilter(
  slot: Pick<TimetableSlot, "division" | "batch">,
  filters: ScheduleFilterOptions,
): boolean {
  const filterDivTokens = splitCohortTokens(filters.division, "division").filter(
    (token) => token !== "ALL",
  );
  const filterBatchTokens = splitCohortTokens(filters.batch, "batch").filter(
    (token) => token !== "ALL",
  );

  if (filterDivTokens.length > 0) {
    const slotDivTokens = splitCohortTokens(slot.division, "division");
    if (
      slotDivTokens.length > 0 &&
      !slotDivTokens.includes("ALL") &&
      !slotDivTokens.some((slotToken) => filterDivTokens.includes(slotToken))
    ) {
      return false;
    }
  }

  if (filterBatchTokens.length > 0) {
    const slotBatchTokens = splitCohortTokens(slot.batch, "batch");
    const divisionContext = filterDivTokens[0] ?? "";
    if (
      slotBatchTokens.length > 0 &&
      !slotBatchTokens.some((slotToken) =>
        filterBatchTokens.some((filterToken) =>
          batchTokenMatches(slotToken, filterToken, divisionContext),
        ),
      )
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Checks whether two timetable entries apply to at least one common student cohort
 * (division + batch, including multi-batch labs like "P1/P2" vs "P2" or "4P1").
 * Legitimate simultaneous labs for disjoint batches ("P1" vs "P2") return false.
 */
export function doCohortScopesOverlap(
  a: { division?: string | null; batch?: string | null },
  b: { division?: string | null; batch?: string | null },
): boolean {
  const divA = splitCohortTokens(a.division, "division").filter((t) => t !== "ALL");
  const divB = splitCohortTokens(b.division, "division").filter((t) => t !== "ALL");

  if (divA.length > 0 && divB.length > 0) {
    const sharedDiv = divA.some((da) => divB.includes(da));
    if (!sharedDiv) return false;
  }

  const batchA = splitCohortTokens(a.batch, "batch").filter((t) => t !== "ALL");
  const batchB = splitCohortTokens(b.batch, "batch").filter((t) => t !== "ALL");
  const divisionContext = divA[0] ?? divB[0] ?? "";

  if (batchA.length > 0 && batchB.length > 0) {
    return batchA.some((ba) =>
      batchB.some((bb) => batchTokenMatches(ba, bb, divisionContext)),
    );
  }

  return true;
}

/**
 * Checks whether a timetable slot is active on `dateISO` within both its semester
 * date window and its version effective window (`effectiveFrom` / `effectiveTo`).
 */
export function isSlotEffectiveOnDate(
  slot: Pick<TimetableSlot, "semesterId" | "effectiveFrom" | "effectiveTo">,
  dateISO: ISODateString,
  semesterById: ReadonlyMap<string, Semester>,
): boolean {
  const semester = semesterById.get(slot.semesterId);
  if (semester) {
    if (dateISO < semester.startDate) return false;
    if (semester.endDate && dateISO > semester.endDate) return false;
  }
  if (slot.effectiveFrom && dateISO < slot.effectiveFrom) return false;
  if (slot.effectiveTo && dateISO > slot.effectiveTo) return false;
  return true;
}
