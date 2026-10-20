import type {
  BeforeAfterImagery,
  Detection,
  FireEvent,
  FwiCellState,
  FwiDailyRow,
} from "../types.ts";
import type { ClusterLoad, FireStore, ObjectStore, ReplaceEventsArgs } from "./types.ts";

export class MemoryFireStore implements FireStore {
  readonly detections = new Map<string, Detection>();
  readonly events = new Map<string, FireEvent>();
  readonly daily = new Map<string, ReplaceEventsArgs["daily"][number]>();
  readonly imagery = new Map<string, BeforeAfterImagery>();
  readonly fwiDaily = new Map<string, FwiDailyRow>();
  readonly fwiState = new Map<string, FwiCellState>();
  inserted = 0;

  async detectionIdsSince(sinceIso: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const detection of this.detections.values()) {
      if (detection.acq_datetime_utc >= sinceIso) ids.add(detection.id);
    }
    return ids;
  }

  async upsertDetections(rows: readonly Detection[], ingestedAt: string): Promise<number> {
    void ingestedAt;
    let added = 0;
    for (const row of rows) {
      if (this.detections.has(row.id)) continue;
      this.detections.set(row.id, row);
      added++;
    }
    this.inserted += added;
    return added;
  }

  async loadClusterInputs(sinceIso: string): Promise<ClusterLoad> {
    const eventIdByDetection = new Map<string, string>();
    for (const event of this.events.values()) {
      for (const id of event.detection_ids) eventIdByDetection.set(id, event.id);
    }
    const touchedEvents = new Set<string>();
    for (const detection of this.detections.values()) {
      if (detection.acq_datetime_utc >= sinceIso) {
        const eventId = eventIdByDetection.get(detection.id);
        if (eventId) touchedEvents.add(eventId);
      }
    }
    const detections: Detection[] = [];
    for (const detection of this.detections.values()) {
      const eventId = eventIdByDetection.get(detection.id);
      if (detection.acq_datetime_utc >= sinceIso || (eventId && touchedEvents.has(eventId))) {
        detections.push(detection);
      }
    }
    return { detections, eventIdByDetection };
  }

  async loadDetectionsBetween(startIso: string, endIso: string): Promise<ClusterLoad> {
    const eventIdByDetection = new Map<string, string>();
    for (const event of this.events.values()) {
      for (const id of event.detection_ids) eventIdByDetection.set(id, event.id);
    }
    const detections = [...this.detections.values()].filter(
      (detection) => detection.acq_datetime_utc >= startIso && detection.acq_datetime_utc < endIso,
    );
    return { detections, eventIdByDetection };
  }

  async loadEventMembersBefore(eventIds: readonly string[], beforeIso: string): Promise<Map<string, Detection[]>> {
    const wanted = new Set(eventIds);
    const grouped = new Map<string, Detection[]>();
    for (const event of this.events.values()) {
      if (!wanted.has(event.id)) continue;
      const members: Detection[] = [];
      for (const id of event.detection_ids) {
        const detection = this.detections.get(id);
        if (detection && detection.acq_datetime_utc < beforeIso) members.push(detection);
      }
      if (members.length > 0) grouped.set(event.id, members);
    }
    return grouped;
  }

  async replaceEvents(args: ReplaceEventsArgs): Promise<void> {
    const previous = new Map<string, FireEvent>();
    for (const id of args.touchedEventIds) {
      const existing = this.events.get(id);
      if (existing) previous.set(id, existing);
      this.events.delete(id);
      for (const key of [...this.daily.keys()]) {
        if (key.startsWith(`${id}|`)) this.daily.delete(key);
      }
    }
    for (const id of args.retiredEventIds) this.imagery.delete(id);
    for (const event of args.events) {
      const prev = previous.get(event.id);
      this.events.set(event.id, {
        ...event,
        province: event.province ?? prev?.province ?? null,
        forest_fraction: event.forest_fraction ?? prev?.forest_fraction ?? null,
        dominant_landcover: event.dominant_landcover ?? prev?.dominant_landcover ?? null,
        cropland_burn: event.cropland_burn ?? prev?.cropland_burn ?? null,
      });
    }
    for (const stat of args.daily) this.daily.set(`${stat.event_id}|${stat.day}`, stat);
    const claimed = new Set(args.events.flatMap((event) => event.detection_ids));
    const replaced = new Set(args.events.map((event) => event.id));
    for (const [id, event] of [...this.events.entries()]) {
      if (replaced.has(id)) continue;
      const keptIds = event.detection_ids.filter((detectionId) => !claimed.has(detectionId));
      if (keptIds.length === event.detection_ids.length) continue;
      if (keptIds.length === 0) {
        this.events.delete(id);
        this.imagery.delete(id);
        for (const key of [...this.daily.keys()]) {
          if (key.startsWith(`${id}|`)) this.daily.delete(key);
        }
        continue;
      }
      this.events.set(id, { ...event, detection_ids: keptIds, detection_count: keptIds.length });
    }
  }

  async listEventsOverlappingYear(year: number): Promise<FireEvent[]> {
    const start = `${year}-01-01T00:00:00Z`;
    const end = `${year + 1}-01-01T00:00:00Z`;
    return [...this.events.values()]
      .filter((event) => event.start < end && event.end >= start)
      .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  }

  async listEventsMissingImagery(limit: number): Promise<FireEvent[]> {
    return [...this.events.values()]
      .filter((event) => !this.imagery.has(event.id))
      .sort((a, b) => b.detection_count - a.detection_count || b.start.localeCompare(a.start))
      .slice(0, limit);
  }

  async saveImagery(imagery: BeforeAfterImagery, updatedAt: string): Promise<void> {
    void updatedAt;
    this.imagery.set(imagery.event_id, imagery);
  }

  async getFwiStates(beforeDay?: string): Promise<FwiCellState[]> {
    if (beforeDay) {
      const candidates = [
        ...[...this.fwiDaily.values()].map((state) => ({ state, priority: state.kind === "era5" ? 0 : 1 })),
        ...[...this.fwiState.values()].map((state) => ({ state, priority: 2 })),
      ].filter(({ state }) => state.day < beforeDay)
        .sort((a, b) => b.state.day.localeCompare(a.state.day) || a.priority - b.priority);
      const selected = new Map<string, FwiCellState>();
      for (const { state } of candidates) if (!selected.has(state.cell_id)) selected.set(state.cell_id, state);
      return [...selected.values()];
    }
    return [...this.fwiState.values()];
  }

  async saveFwi(
    daily: readonly FwiDailyRow[],
    states: readonly FwiCellState[],
    updatedAt: string,
  ): Promise<void> {
    void updatedAt;
    for (const row of daily) this.fwiDaily.set(`${row.cell_id}|${row.day}|${row.kind}`, row);
    for (const state of states) {
      const existing = this.fwiState.get(state.cell_id);
      if (!existing || state.day >= existing.day) this.fwiState.set(state.cell_id, state);
    }
  }
}

export class MemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, string>();

  async putJson(key: string, value: unknown): Promise<void> {
    this.objects.set(key, JSON.stringify(value));
  }

  async getJson(key: string): Promise<unknown> {
    const text = this.objects.get(key);
    return text ? (JSON.parse(text) as unknown) : null;
  }
}
