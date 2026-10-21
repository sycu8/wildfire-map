import type {
  BeforeAfterImagery,
  Detection,
  EventDailyStat,
  FireEvent,
  FwiCellState,
  FwiDailyRow,
} from "../types.ts";

export interface ClusterLoad {
  detections: Detection[];
  eventIdByDetection: Map<string, string>;
}

export interface ReplaceEventsArgs {
  events: readonly FireEvent[];
  daily: readonly EventDailyStat[];
  touchedEventIds: readonly string[];
  retiredEventIds: readonly string[];
  updatedAt: string;
}

export interface FireStore {
  upsertDetections(rows: readonly Detection[], ingestedAt: string, builtUpKm?: number): Promise<number>;
  /**
   * Ids acquired at or after `sinceIso`. The firms cron uses this so a
   * DAY_RANGE=2 re-read does not label rows that are already stored.
   */
  detectionIdsSince?(sinceIso: string): Promise<Set<string>>;
  /**
   * Full-history filter fill, one month at a time inside the store.
   * The firms cron does not call this.
   */
  recomputePublicFilter?(sinceIso: string): Promise<number>;
  /** One calendar month of the full-history fill. Safe to run again. */
  recomputePublicFilterMonth?(monthStart: string): Promise<number>;
  /**
   * Classify rows inserted with `ingestedAt`, plus the current 12-month cells
   * whose detection-day set changed. No matching rows means no writes.
   */
  recomputeIngestedFilter?(ingestedAt: string, nowIso: string, builtUpKm?: number): Promise<number>;
  loadClusterInputs(sinceIso: string): Promise<ClusterLoad>;
  /** Detections with acq in [startIso, endIso). Does not pull other days of the same event. */
  loadDetectionsBetween(startIso: string, endIso: string): Promise<ClusterLoad>;
  /** Members of these events acquired strictly before `beforeIso`. */
  loadEventMembersBefore(eventIds: readonly string[], beforeIso: string): Promise<Map<string, Detection[]>>;
  replaceEvents(args: ReplaceEventsArgs): Promise<void>;
  listEventsOverlappingYear(year: number): Promise<FireEvent[]>;
  listEventsMissingImagery(limit: number): Promise<FireEvent[]>;
  saveImagery(imagery: BeforeAfterImagery, updatedAt: string): Promise<void>;
  /** With beforeDay, return the latest daily seed strictly before the forecast issue date. */
  getFwiStates(beforeDay?: string): Promise<FwiCellState[]>;
  saveFwi(daily: readonly FwiDailyRow[], states: readonly FwiCellState[], updatedAt: string): Promise<void>;
}

export interface ObjectStore {
  putJson(key: string, value: unknown): Promise<void>;
  getJson(key: string): Promise<unknown>;
}
