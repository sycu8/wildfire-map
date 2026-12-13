import { authenticate, sameOriginWrite, type AuthEnv } from "../ops/auth.ts";
import { response, body, CaseError } from "../incidents/model.ts";
import type { Article } from "../seo/articles.ts";
import { validateCopy, type Copy } from "./generate.ts";
import { BULLETIN_KEY, cleanUrl, groupNews, sections, type Bulletin } from "../news/bulletin.ts";

type EnvAccess = AuthEnv & { ASSETS: R2Bucket; P1_ENABLED?: string };
type StoredImage = import("../../../shared/article-images.ts").Illustration & { key: string };
function figures(raw?: string): StoredImage[] {
  return JSON.parse(raw ?? "[]");
}
function descriptions(raw?: string) {
  return figures(raw).map(({ alt, caption }) => ({ alt, caption }));
}
type Row = Copy & {
  inline_images: string;
  week: string;
  slug: string;
  topic: string;
  state: string;
  version: number;
  cover: string | null;
  refs: string;
  published_at: string;
  changed: string;
};
const publicSelect = "SELECT slug,topic,title,lead,refs,published_at";
const publicFrom = " FROM weekly_articles WHERE state='published'";
export async function publishedArticles(db: D1Database, path: string): Promise<Article[]> {
  const detail = path.toLowerCase().match(/^\/bai-viet\/([a-z0-9-]+)\/?$/);
  const sql =
    publicSelect + (detail ? ",body,inline_images" : "") + publicFrom + (detail ? " AND slug=?" : " ORDER BY published_at DESC");
  const statement = db.prepare(sql);
  const rows = await (detail ? statement.bind(detail[1]) : statement).all<Row>();
  return rows.results.map((r) => {
    const refs = JSON.parse(r.refs) as { name: string; url: string }[];
    const content =
      (r.body ?? "") +
      "\n\n## Nguồn tham khảo\n\n" +
      refs.map((s) => "- [" + s.name + "](" + s.url + ")").join("\n");
    return {
      slug: r.slug,
      topic: r.topic,
      titleVi: r.title,
      titleEn: r.title,
      descriptionVi: r.lead,
      descriptionEn: r.lead,
      updated: new Date(Date.parse(r.published_at) + 7 * 3600000).toISOString().slice(0, 10),
      bodyVi: content,
      inlineImages: descriptions(r.inline_images),
      bodyEn: "",
      faqs: [],
    };
  });
}
async function home(env: EnvAccess) {
  const [feed, posts] = await Promise.all([
    env.ASSETS.get(BULLETIN_KEY)
      .then((x) => x?.json<Bulletin>())
      .catch(() => null),
    env.DB.prepare(
      "SELECT slug,title,topic FROM weekly_articles WHERE state='published' ORDER BY published_at DESC LIMIT 3",
    )
      .all()
      .catch(() => null),
  ]);
  const stories = groupNews(
    (feed?.stories ?? []).filter((s) => cleanUrl(s.url) && Object.hasOwn(sections, s.topic)),
  )
    .slice(0, 6)
    .map(({ lead: s }) => ({
      title: s.title,
      url: s.url,
      source: s.source,
      date: s.publishedAt,
      topic: sections[s.topic],
    }));
  return Response.json({ stories, articles: posts?.results ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
async function image(env: EnvAccess, slug: string, preview: boolean, slot = 0) {
  const row = await env.DB.prepare(
    "SELECT cover,inline_images FROM weekly_articles WHERE slug=?" + (preview ? "" : " AND state='published'"),
  )
    .bind(slug)
    .first<Pick<Row, "cover" | "inline_images">>();
  const key = slot ? figures(row?.inline_images)[slot - 1]?.key : row?.cover;
  const file = key && (await env.ASSETS.get(key));
  if (!file) return response({ error: "not_found" }, 404);
  return new Response(file.body, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": preview ? "private,no-store" : "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export async function review(db: D1Database, actor: string, input: Record<string, unknown>) {
  const { week, action, version } = input;
  if (
    typeof week !== "string" ||
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    !["save", "approve", "reject", "withdraw", "restore"].includes(String(action)) ||
    typeof action !== "string"
  )
    throw new CaseError(400, "invalid_input");
  const current = await db.prepare("SELECT * FROM weekly_articles WHERE week=?").bind(week).first<Row>();
  const expected = action === "withdraw" ? "published" : action === "restore" ? "rejected" : "draft";
  if (!current || current.version !== version || current.state !== expected)
    throw new CaseError(409, "draft_changed");
  const copy = action === "save" ? ({ title: input.title, lead: input.lead, body: input.body } as Copy) : current;
  if ((action === "save" || action === "approve") && !validateCopy(copy, action === "approve"))
    throw new CaseError(400, "invalid_copy");
  const state = action === "approve" ? "published" : action === "reject" ? "rejected" : "draft";
  const stamp = new Date().toISOString();
  const update = await db
    .prepare(
      `UPDATE weekly_articles SET state=?, title=?,lead=?,body=?,published_at=?,reviewer=?,changed=?,version=version+1
 WHERE week=? AND state=? AND version=?`,
    )
    .bind(
      state,
      copy.title.trim(),
      copy.lead.trim(),
      copy.body.trim(),
      state === "published" ? stamp : null,
      actor,
      stamp,
      week,
      expected,
      version,
    )
    .run();
  if (!update.meta.changes) throw new CaseError(409, "draft_changed");
  return response({ ok: true, state });
}
export async function editorialRoute(req: Request, env: EnvAccess): Promise<Response | null> {
  const url = new URL(req.url),
    path = url.pathname;
  const cover = /^\/article-covers\/([a-z-]+-\d{4}-\d{2}-\d{2})\.webp$/.exec(path);
  if (path === "/api/home-reading" && req.method === "GET") return home(env);
  if (cover && (req.method === "GET" || req.method === "HEAD")) return image(env, cover[1], false);
  const figure = /^\/article-media\/([a-z-]+-\d{4}-\d{2}-\d{2})\/([12])\.webp$/.exec(path);
  if (figure && (req.method === "GET" || req.method === "HEAD")) return image(env, figure[1], false, Number(figure[2]));
  if (path !== "/api/ops/editorial") return null;
  try {
    if (env.P1_ENABLED !== "true") return response({ error: "disabled" }, 503);
    const actor = await authenticate(req, env);
    if (!actor.memberships.some((m) => m.role === "admin")) return response({ error: "forbidden" }, 403);
    if (req.method === "GET") {
      const slug = url.searchParams.get("cover");
      const slot = url.searchParams.get("figure");
      if (slot !== null && !/^[12]$/.test(slot)) throw new CaseError(400, "invalid_input");
      if (slug) return image(env, slug, true, Number(slot));
      const rows = await env.DB.prepare(
        "SELECT week,state,version,slug,topic,title,lead,body,refs,inline_images,changed,reviewer,failure,published_at FROM weekly_articles ORDER BY week DESC LIMIT 52",
      ).all<Row>();
      return response(rows.results.map(({inline_images, ...r}) => ({ ...r, refs: JSON.parse(r.refs), inlineImages: descriptions(inline_images) })));
    }
    if (req.method !== "POST") return response({ error: "method" }, 405);
    sameOriginWrite(req);
    const input = await body(req);
    if (input.action === "approve") {
      if (typeof input.week !== "string") throw new CaseError(400, "invalid_input");
      const asset = await env.DB.prepare("SELECT cover,inline_images FROM weekly_articles WHERE week=? AND state='draft'")
        .bind(input.week)
        .first<Pick<Row, "cover" | "inline_images">>();
      if (!asset?.cover || !(await env.ASSETS.head(asset.cover))) throw new CaseError(409, "missing_cover");
      for (const { key } of figures(asset.inline_images)) {
        if (!(await env.ASSETS.head(key))) throw new CaseError(409, "missing_image");
      }
    }
    return await review(env.DB, actor.email, input);
  } catch (err) {
    if (err instanceof CaseError) return response({ error: err.code }, err.status);
    return response({ error: "unavailable" }, 503);
  }
}
