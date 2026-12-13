import { issue } from "./briefs.ts";
import { fold } from "../news/match.ts";
import { log } from "../log.ts";
export type WriterEnv = Pick<Env, "DB" | "ASSETS" | "AI" | "IMAGES">;
export type Copy = { title: string; lead: string; body: string };
export function validateCopy(copy: Copy, forPublication = true) {
  const { title, lead, body } = copy;
  if (
    ![title, lead, body].every(
      (x) => typeof x === "string" && x.trim() && !/(?:https?:|www\.|<[^>]+>|\]\(|\u0000)/i.test(x),
    )
  )
    return false;
  if (title.length > 155 || lead.length > 600 || body.length > 18000 || /[\r\n]/.test(title + lead)) return false;
  if (
    forPublication &&
    /(mùa (?:khô|mưa) năm nay|năm nay kéo dài|hôm qua|sáng nay|chiều nay|theo ghi nhận của (?:phóng viên|chúng tôi))/iu.test(
      lead + " " + body,
    )
  )
    return false;
  const sentences = body
    .split(/[.!?\n]/)
    .map((s) => fold(s))
    .filter((s) => s.length > 60);
  if (forPublication && new Set(sentences).size < sentences.length - 1) return false;
  return (
    !forPublication ||
    (title.length >= 12 &&
      lead.length >= 60 &&
      body.trim().split(/\s+/).length >= 550 &&
      (body.match(/^## .+/gm)?.length ?? 0) >= 2 &&
      /[.!?…”]$/.test(body.trim()))
  );
}
export function parseDraft(raw: string): Copy {
  const parts = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/\*\*|\r/g, "")
    .trim()
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const title = (parts.shift() ?? "").replace(/^#*\s*(?:Tiêu đề\s*:\s*)?/i, "");
  const lead = (parts.shift() ?? "").replace(/^(?:Sapo|Sa pô|Dẫn nhập)\s*:\s*/i, "");
  const body = parts.map((x) => x.replace(/^#{2,}\s*/, "## ")).join("\n\n");
  return { title, lead, body };
}
async function write(ai: Ai, plan: ReturnType<typeof issue>, recent: string[], attempt: number) {
  const result = await ai.run("@cf/qwen/qwen3.8-27b", {
    messages: [
      {
        role: "system",
        content:
          "Bạn viết báo phổ biến kiến thức bảo vệ rừng và phòng cháy cho gia đình, học sinh và người dân Việt Nam. Viết một bài chuyên đề gốc, mạch lạc, tự nhiên, giàu chi tiết quan sát, giọng điềm tĩnh, dùng tiếng Việt chuẩn. Chỉ dùng sự kiện trong hồ sơ đã kiểm chứng, nêu tên cơ quan trong câu có thông tin từ nguồn. Nếu cần ví dụ giả định, nói rõ đó là minh họa, không dựng phóng sự. Không nhận xét thời tiết, diễn biến, xu hướng, địa điểm hay sự kiện hiện tại. Không bịa lời kể, nhân vật, phát ngôn, số liệu, địa danh hoặc trải nghiệm thực địa. Không quảng cáo, không cổ vũ tự chữa cháy hay tiếp cận nguy hiểm, không hướng dẫn đốt. Phân biệt ví dụ giả định và thực tế. Không đưa URL, HTML, nguồn cuối bài hoặc lời giới thiệu bản thân.",
      },
      {
        role: "user",
        content: [
          "Chuyên mục: " + plan.topic + ". Câu hỏi trọng tâm: " + plan.angle,
          "Trả lời ngay trong đoạn dẫn. Chọn một hiểu lầm dễ gặp, giải thích nguyên nhân bằng ngôn ngữ đời thường. Để người đọc làm được một việc cụ thể sau khi đọc, ví dụ hướng dẫn trẻ quan sát, đọc đúng một bản đồ hoặc đổi một thói quen có nguy cơ gây cháy.",
          "Với công nghệ, nêu thiết bị đo gì, một ứng dụng có thật, giới hạn và quyết định của người dùng. Không suy diễn nguyên nhân hay quy mô cháy từ điểm nhiệt. Không dùng bản đồ trống để kết luận an toàn.",
          "Nếu có hoạt động giáo dục, chỉ dùng mô hình, ảnh hoặc vật liệu sẵn có ở nhà, không thử với lửa. Không viết hướng dẫn mua giống, trồng dặm, đếm cây hay lập báo cáo nội bộ.",
          "Tránh lặp các bài: " + JSON.stringify(recent) + ".",
          "Dữ kiện dùng được: " + plan.sources.map((s) => s.name + ". " + s.facts).join("\n"),
          "Dòng đầu là nhan đề hấp dẫn dưới 100 ký tự. Dòng thứ hai là đoạn dẫn 2 câu dưới 400 ký tự. Không ghi nhãn Tiêu đề hay Sapo. Sau đó viết thân bài 650–850 từ, 3 hoặc 4 đề mục bắt đầu bằng ## và dấu cách. Mỗi mục có 2–4 đoạn văn ngắn. Cách đoạn bằng dòng trống. Không liệt kê, không dùng câu sáo rỗng. Kết thúc bằng một việc cụ thể, an toàn mà độc giả có thể áp dụng.",
          "Mỗi đoạn phải đóng góp một dữ kiện, một quan sát hoặc một ví dụ mới. Không kéo dài bài bằng chuyện tưởng tượng. Không chép câu từ hồ sơ, không lặp ý, không đặt mục Kết luận, tránh các cụm từ chung chung như đóng vai trò quan trọng, điều này giúp, hiệu quả và bền vững. Mỗi đoạn trả lời một câu hỏi mới. Không bịa tên người.",
          attempt > 1 ? "Viết lại trọn vẹn, lưu ý đủ độ dài, đề mục và câu kết." : "",
        ].join("\n"),
      },
    ],
    max_tokens: 4500,
    temperature: 0.61,
    chat_template_kwargs: { enable_thinking: false },
  });
  const output = result as { response?: string; choices?: { message?: { content?: string } }[] };
  const raw = output.choices?.[0]?.message?.content ?? output.response;
  if (!raw) throw Error("empty");
  const copy = parseDraft(raw);
  if (!validateCopy(copy) || recent.some((t) => fold(t) === fold(copy.title))) throw Error("quality");
  return copy;
}
async function illustrate(env: WriterEnv, week: string, art: string, attempt: number, slot = 0) {
  const out = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", {
    prompt:
      "Landscape editorial gouache illustration for a Vietnamese forestry magazine. " +
      art +
      ". Central horizontal composition, deep emerald and ochre, textured paper, quiet reportage style, natural light. No text, no logos, no lettering, no captions.",
    steps: 4,
  });
  const image = (out as { image?: string }).image;
  if (!image) throw Error("empty_image");
  const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
  const webp = await env.IMAGES.input(new Blob([bytes]).stream())
    .transform({ width: 960, height: 540, fit: "cover" })
    .output({ format: "image/webp", quality: 86 });
  const buffer = await webp.response().arrayBuffer();
  if (buffer.byteLength < 1000 || new TextDecoder().decode(buffer.slice(8, 12)) !== "WEBP") throw Error("format");
  const key = "editorial/" + week + "-" + attempt + (slot ? "-inline-" + slot : "") + ".webp";
  if (!(await env.ASSETS.put(key, buffer, { httpMetadata: { contentType: "image/webp" } })))
    throw Error("storage");
  return key;
}
export async function generateWeekly(env: WriterEnv, now: Date) {
  const plan = issue(now),
    stamp = now.toISOString(),
    db = env.DB;
  // Single atomic claim, including stale attempts. A reviewed or rejected edition cannot be replaced by cron.
  const claim = await db
    .prepare(
      `INSERT INTO weekly_articles(week,slug,topic,state,changed) VALUES(?,?,?,'writing',?)
 ON CONFLICT(week) DO UPDATE SET state='writing',slug=excluded.slug,topic=excluded.topic,attempts=attempts+1,changed=excluded.changed,failure=NULL
 WHERE state IN ('failed','writing') AND attempts<3 AND changed<? RETURNING attempts`,
    )
    .bind(plan.week, plan.slug, plan.topic, stamp, new Date(+now - 20 * 60000).toISOString())
    .first<{ attempts: number }>();
  if (!claim) return;
  const refs = JSON.stringify(plan.sources.map(({ name, url }) => ({ name, url })));
  let stage = "text";
  try {
    const recent = await db
      .prepare("SELECT title FROM weekly_articles WHERE title<>'' ORDER BY week DESC LIMIT 26")
      .all<{ title: string }>();
    const copy = await write(
      env.AI,
      plan,
      recent.results.map((x) => x.title),
      claim.attempts,
    );
    stage = "image";
    const [cover, ...keys] = await Promise.all(
      [plan.art, ...plan.scenes.map((scene) => scene.art)].map((art, slot) =>
        illustrate(env, plan.week, art, claim.attempts, slot),
      ),
    );
    const images = plan.scenes.map(({ alt, caption }, i) => ({ key: keys[i], alt, caption }));
    stage = "save";
    await db
      .prepare(
        `UPDATE weekly_articles SET state='draft',title=?,lead=?,body=?,refs=?,cover=?,inline_images=?,changed=?
   WHERE week=? AND state='writing' AND attempts=?`,
      )
      .bind(copy.title, copy.lead, copy.body, refs, cover, JSON.stringify(images), new Date().toISOString(), plan.week, claim.attempts)
      .run();
  } catch (error) {
    if (error instanceof Error && error.message === "quality") stage = "quality";
    await db
      .prepare(
        "UPDATE weekly_articles SET state='failed',failure=?,changed=? WHERE week=? AND attempts=? AND state='writing'",
      )
      .bind(stage, new Date().toISOString(), plan.week, claim.attempts)
      .run();
    log("warn", "weekly_draft_failed", { stage, week: plan.week, attempt: claim.attempts });
  }
}
