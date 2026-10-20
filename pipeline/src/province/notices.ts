export interface ProvinceNotice {
  id: number;
  province_slug: string;
  title_vi: string;
  title_en: string;
  body_vi: string;
  body_en: string;
  source_url: string;
  source_name: string;
  published_at: string;
  created_at: string;
}

export interface NoticeRead {
  forSlug(slug: string): Promise<ProvinceNotice[]>;
}

interface NoticeSqlRow {
  id: number;
  province_slug: string;
  title_vi: string;
  title_en: string;
  body_vi: string;
  body_en: string;
  source_url: string;
  source_name: string;
  published_at: string;
  created_at: string;
}

const NOTICE_SQL = `SELECT id, province_slug, title_vi, title_en, body_vi, body_en,
  source_url, source_name, published_at, created_at
  FROM province_notices
  WHERE province_slug = ?1
  ORDER BY published_at DESC, id DESC`;

export class D1NoticeRead implements NoticeRead {
  constructor(private readonly db: D1Database) {}

  async forSlug(slug: string): Promise<ProvinceNotice[]> {
    try {
      const response = await this.db.prepare(NOTICE_SQL).bind(slug).all<NoticeSqlRow>();
      return (response.results ?? []).flatMap((row) => {
        const notice = noticeFrom(row);
        return notice ? [notice] : [];
      });
    } catch (error) {
      if (missingNoticesTable(error)) return [];
      throw error;
    }
  }
}

export function noticeFrom(row: NoticeSqlRow): ProvinceNotice | null {
  const source = httpUrl(row.source_url);
  if (!source) return null;
  if (!row.title_vi || !row.title_en || !row.body_vi || !row.body_en || !row.source_name) return null;
  if (!row.published_at || !row.created_at) return null;
  return {
    id: Number(row.id),
    province_slug: row.province_slug,
    title_vi: row.title_vi,
    title_en: row.title_en,
    body_vi: row.body_vi,
    body_en: row.body_en,
    source_url: source,
    source_name: row.source_name,
    published_at: row.published_at,
    created_at: row.created_at,
  };
}

export function httpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function missingNoticesTable(error: unknown): boolean {
  const message = errorText(error);
  return /no such table:\s*province_notices/i.test(message);
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.message} ${errorText(error.cause)}`;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return String(error ?? "");
}
