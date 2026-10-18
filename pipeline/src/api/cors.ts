export interface CorsDecision {
  allow: boolean;
  origin: string | null;
}

/**
 * Same-origin only. A missing Origin is allowed (curl, same-origin navigation).
 * A present Origin must match the request host. Cross-origin is rejected.
 */
export function corsDecision(request: Request): CorsDecision {
  const origin = request.headers.get("Origin");
  if (origin == null || origin === "") return { allow: true, origin: null };
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    return { allow: false, origin };
  }
  const requestHost = new URL(request.url).host;
  if (originHost !== requestHost) return { allow: false, origin };
  return { allow: true, origin };
}

export function applyCors(headers: Headers, decision: CorsDecision): void {
  headers.set("Vary", "Origin");
  if (decision.origin) {
    headers.set("Access-Control-Allow-Origin", decision.origin);
  }
}
