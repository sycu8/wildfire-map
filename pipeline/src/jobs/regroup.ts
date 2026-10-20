import { assignProvinceCodes } from "../admin/provinces.ts";
import { bundledProvinceIndex } from "../boundaries/bundled.ts";
import { clusterDetections } from "../cluster/cluster.ts";
import { buildEvent, dailyStats } from "../cluster/stats.ts";
import { CLUSTER } from "../config.ts";
import type { FireStore } from "../store/types.ts";
import type { Detection, FireEvent } from "../types.ts";

export const REGROUP_PATH = "/api/admin/regroup";

export interface RegroupDayResult {
  day: string;
  window_start: string;
  window_end: string;
  detections: number;
  events: number;
  retained: number;
}

/**
 * One UTC day, plus the 36 h cluster overlap before it.
 * A second call for the same day reclusters that window and writes the same events.
 */
export function regroupWindow(day: string): { start: string; end: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const startMs = Date.parse(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(startMs)) return null;
  if (new Date(startMs).toISOString().slice(0, 10) !== day) return null;
  return {
    start: new Date(startMs - CLUSTER.epsHours * 3_600_000).toISOString(),
    end: new Date(startMs + 24 * 3_600_000).toISOString(),
  };
}

/**
 * Regroup events for one UTC day.
 * The read is bounded to that day and the 36 h before it, so an 8-day backfill
 * is eight calls instead of one query that pulls every detection sharing an event.
 * Members older than the window stay on the event they already belong to.
 */
export async function regroupEventsForDay(args: {
  store: FireStore;
  day: string;
  now?: Date;
}): Promise<RegroupDayResult> {
  const window = regroupWindow(args.day);
  if (!window) throw new Error("invalid day");
  const loaded = await args.store.loadDetectionsBetween(window.start, window.end);
  const clustered = clusterDetections(loaded.detections, {
    previousEventId: (id) => loaded.eventIdByDetection.get(id),
  });
  const retained = await args.store.loadEventMembersBefore(clustered.touchedEventIds, window.start);
  const byId = new Map(loaded.detections.map((detection) => [detection.id, detection]));
  const events: FireEvent[] = [];
  const membersByEvent = new Map<string, Detection[]>();
  const reused = new Set<string>();
  let retainedCount = 0;

  const compose = (id: string, windowMembers: Detection[]) => {
    const seen = new Set(windowMembers.map((detection) => detection.id));
    const extra = (retained.get(id) ?? []).filter((detection) => !seen.has(detection.id));
    const members = [...windowMembers, ...extra];
    if (members.length === 0) return;
    retainedCount += extra.length;
    events.push(buildEvent(members, id));
    membersByEvent.set(id, members);
    reused.add(id);
  };

  for (const event of clustered.events) {
    const windowMembers = event.detection_ids
      .map((id) => byId.get(id))
      .filter((row): row is Detection => row != null);
    compose(event.id, windowMembers);
  }
  for (const id of clustered.retiredEventIds) {
    if (!reused.has(id)) compose(id, []);
  }

  const retired = clustered.retiredEventIds.filter((id) => !reused.has(id));
  const touched = [...new Set([...clustered.touchedEventIds, ...events.map((event) => event.id)])].sort();
  const members = [...membersByEvent.values()].flat();
  assignProvinceCodes(members, events, bundledProvinceIndex);
  const daily = events.flatMap((event) =>
    dailyStats(
      event,
      (membersByEvent.get(event.id) ?? []).filter((member) => member.province != null),
    ),
  );
  await args.store.replaceEvents({
    events,
    daily,
    touchedEventIds: touched,
    retiredEventIds: retired,
    updatedAt: (args.now ?? new Date()).toISOString(),
  });
  return {
    day: args.day,
    window_start: window.start,
    window_end: window.end,
    detections: loaded.detections.length,
    events: events.length,
    retained: retainedCount,
  };
}

function tokensMatch(expected: string, presented: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(expected);
  const b = encoder.encode(presented);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0 && presented.length > 0;
}

function authorized(request: Request, token: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  return tokensMatch(token, presented);
}

async function requestedDay(request: Request): Promise<string | null> {
  const query = new URL(request.url).searchParams.get("day");
  if (query) return query;
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) return null;
  try {
    const body = (await request.json()) as { day?: unknown };
    return typeof body.day === "string" ? body.day : null;
  } catch {
    return null;
  }
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * Admin route. `REGROUP_TOKEN` is a Worker secret, not a wrangler var.
 * Unset secret answers 404. One UTC day per call.
 */
export async function regroupResponse(request: Request, store: FireStore, token: string | undefined): Promise<Response> {
  if (!token) return json({ error: "not_found" }, 404);
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!authorized(request, token)) return json({ error: "unauthorized" }, 401);
  const day = await requestedDay(request);
  if (!day || !regroupWindow(day)) return json({ error: "invalid_day" }, 400);
  const result = await regroupEventsForDay({ store, day });
  return json(result, 200);
}
