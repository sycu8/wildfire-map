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
  upsertDetections(rows: readonly Detection[], ingestedAt: string): Promise<number>;
  loadClusterInputs(sinceIso: string): Promise<ClusterLoad>;
  replaceEvents(args: ReplaceEventsArgs): Promise<void>;
  listEventsOverlappingYear(year: number): Promise<FireEvent[]>;
  listEventsMissingImagery(limit: number): Promise<FireEvent[]>;
  saveImagery(imagery: BeforeAfterImagery, updatedAt: string): Promise<void>;
  getFwiStates(): Promise<FwiCellState[]>;
  saveFwi(daily: readonly FwiDailyRow[], states: readonly FwiCellState[], updatedAt: string): Promise<void>;
}

export interface ObjectStore {
  putJson(key: string, value: unknown): Promise<void>;
  getJson(key: string): Promise<unknown>;
}
