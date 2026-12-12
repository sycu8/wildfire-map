export * from "../../../shared/incidents.ts";
export const CASE_ID = /^[A-Za-z0-9_-]{1,96}$/;
export class CaseError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
export function response(body: unknown, status = 200) {
  return Response.json(body, {status, headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}
export function text(value: unknown, max: number, required = true): string {
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) throw new CaseError(400,"invalid_input");
  return value.trim();
}
export function date(value: unknown): string {
  const raw = text(value,40);
  if (!Number.isFinite(Date.parse(raw))) throw new CaseError(400,"invalid_date");
  return new Date(raw).toISOString();
}
export function safeUrl(value: unknown): string | null {
  if (value == null || value === "") return null;
  let url: URL; try { url = new URL(text(value,2048)); } catch { throw new CaseError(400,"invalid_url"); }
  if (url.protocol !== "https:" || url.username || url.password) throw new CaseError(400,"invalid_url");
  return url.href;
}
export async function body(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) throw new CaseError(415,"json_required");
  if (Number(request.headers.get("Content-Length")) > 65536) throw new CaseError(413,"body_too_large");
  const reader = request.body?.getReader(); if (!reader) throw new CaseError(400,"invalid_body");
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) { const {done,value} = await reader.read(); if(done) break; size += value.byteLength;
    if(size > 65536) { await reader.cancel(); throw new CaseError(413,"body_too_large"); } chunks.push(value); }
  const bytes = new Uint8Array(size); let offset = 0;
  for(const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length; }
  let parsed: unknown; try { parsed = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new CaseError(400,"invalid_json"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new CaseError(400,"invalid_body");
  return parsed as Record<string,unknown>;
}
