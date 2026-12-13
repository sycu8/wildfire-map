import { illustratedBlocks, illustrationCredit, type Illustration } from "../../../shared/article-images.ts";
import { el, button, link, json, time } from "../incidents/ui.ts";
import "./editorial.css";
type Draft = {
  inlineImages?: Illustration[];
  week: string;
  slug: string;
  version: number;
  topic: string;
  title: string;
  lead: string;
  body: string;
  refs: { name: string; url: string }[];
  changed: string;
  reviewer: string | null;
  state: keyof typeof labels;
  failure: string | null;
};
const api = "/api/ops/editorial";
const labels = {
  writing: "Đang soạn bài",
  draft: "Chờ duyệt",
  published: "Đã xuất bản",
  rejected: "Đã từ chối",
  failed: "Chưa tạo được bài",
};
function input(caption: string, value: string, rows: number, max: number) {
  const label = el("label", caption),
    control = el("textarea");
  control.rows = rows;
  control.value = value;
  control.maxLength = max;
  label.append(control);
  return { label, control };
}
export async function editorialPanel(target: HTMLElement) {
  target.classList.add("weekly-editor");
  const heading = el("h2", "Duyệt bài viết"),
    note = el(
      "p",
      "Mỗi Chủ nhật, hệ thống soạn một bài tiếng Việt kèm ảnh bìa và hai tranh minh họa. Chỉ đăng sau khi quản trị viên kiểm tra và phê duyệt.",
    );
  const status = el("p", "Đang tải…");
  status.setAttribute("role", "status");
  target.replaceChildren(heading, note, link("Xem mục Bài viết", "/bai-viet"), status);
  let rows: Draft[];
  try {
    rows = await json<Draft[]>(api);
  } catch (e) {
    status.textContent = (e as Error).message;
    return;
  }
  status.textContent = rows.length
    ? rows.filter((r) => r.state === "draft").length + " bài chờ duyệt"
    : "Chưa có bản nháp.";
  for (const row of rows) {
    const card = el("details", undefined, "case-card"),
      summary = el("summary", labels[row.state] + " · " + row.week + " · " + (row.title || row.topic));
    card.open = row.state === "draft" && !target.querySelector("details[open]");
    card.append(
      summary,
      el("p", row.topic + " · " + time(row.changed) + (row.reviewer ? " · " + row.reviewer : "")),
    );
    target.append(card);
    if (row.state === "failed" || row.state === "writing") {
      if (row.failure)
        card.append(el("p", "Bước gặp lỗi: " + row.failure + ". Hệ thống thử tối đa ba lần trong kỳ."));
      continue;
    }
    const alert = el("p");
    alert.setAttribute("role", "status");
    const actions = el("div", undefined, "case-actions");
    const title = input("Tiêu đề", row.title, 2, 155),
      lead = input("Đoạn dẫn", row.lead, 4, 600),
      body = input(
        "Nội dung · Dùng ## ở đầu dòng cho tiêu đề mục, cách đoạn bằng dòng trống",
        row.body,
        20,
        18000,
      );
    const values = () => ({ title: title.control.value, lead: lead.control.value, body: body.control.value });
    const dirty = () => Object.entries(values()).some(([k, v]) => row[k as "title" | "lead" | "body"] !== v);
    const checked = el("input");
    checked.type = "checkbox";
    async function run(action: string) {
      if (action === "approve" && (dirty() || !checked.checked)) return;
      if (action === "approve" && !confirm("Đăng bài đã duyệt lên FireTrace ngay bây giờ?")) return;
      if (action === "withdraw" && !confirm("Ẩn bài khỏi trang công khai và chuyển về bản nháp?")) return;
      if (action === "reject" && !confirm("Từ chối bản nháp này? Các sửa đổi chưa lưu sẽ bị bỏ.")) return;
      const buttons = actions.querySelectorAll("button");
      buttons.forEach((b) => (b.disabled = true));
      alert.textContent = "Đang lưu…";
      try {
        const response = await fetch(api, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            week: row.week,
            version: row.version,
            action,
            ...(action === "save" ? values() : {}),
          }),
        });
        if (!response.ok) {
          const error = (await response.json().catch(() => ({}))) as { error?: string };
          throw Error(
            error.error === "invalid_copy"
              ? "Kiểm tra tiêu đề và đoạn dẫn trên một dòng, nội dung không có liên kết hay HTML. Khi đăng cần ít nhất 550 từ, 2 đề mục và câu kết đầy đủ."
              : error.error === "missing_cover" || error.error === "missing_image"
                ? "Chưa có hình minh họa."
                : response.status === 409
                  ? "Bài đã thay đổi. Hãy tải lại trước khi duyệt."
                  : "Không lưu được. Kiểm tra kết nối và quyền quản trị.",
          );
        }
        await editorialPanel(target);
        const notice = target.querySelector('[role="status"]');
        if (notice) notice.prepend(action === "approve" ? "Đã xuất bản. " : "Đã lưu. ");
      } catch (e) {
        alert.textContent = (e as Error).message;
        buttons.forEach((b) => (b.disabled = false));
        sync();
      }
    }
    const save = button("Lưu bản nháp", () => run("save")),
      approve = button("Duyệt và đăng", () => run("approve"));
    function sync() {
      save.disabled = !dirty();
      approve.disabled = dirty() || !checked.checked;
    }
    if (row.state === "published") {
      card.append(link("Đọc bài đã đăng", "/bai-viet/" + row.slug));
      actions.append(button("Gỡ về bản nháp", () => run("withdraw")));
    } else if (row.state === "rejected") {
      actions.append(button("Khôi phục bản nháp", () => run("restore")));
    } else {
      const img = el("img");
      img.alt = "Minh họa do Workers AI tạo";
      img.src = api + "?cover=" + encodeURIComponent(row.slug);
      img.loading = "lazy";
      const refs = el("ul");
      for (const source of row.refs) {
        const li = el("li"),
          a = link(source.name, source.url);
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        li.append(a);
        refs.append(li);
      }
      const check = el("label", "Tôi đã kiểm tra dữ kiện, hướng dẫn an toàn, nguồn và ảnh minh họa.");
      check.prepend(checked);
      check.className = "weekly-check";
      const counter = el("p");
      const update = () => {
        counter.textContent =
          body.control.value.trim().split(/\s+/).filter(Boolean).length +
          " từ" +
          (dirty() ? " · Lưu thay đổi trước khi duyệt." : "");
        checked.checked = false;
        sync();
      };
      for (const field of [title, lead, body]) field.control.addEventListener("input", update);
      checked.onchange = sync;
      update();
      const preview = el("article", undefined, "weekly-preview"),
        edit = el("div");
      edit.append(title.label, lead.label, body.label);
      edit.hidden = true;
      const renderPreview = () => {
        const { title, lead, body } = values();
        preview.replaceChildren(el("h2", title), el("strong", lead));
        for (const {part: block, slot} of illustratedBlocks(body)) {
          preview.append(block.startsWith("## ") ? el("h3", block.slice(3)) : el("p", block));
          const image = slot && row.inlineImages?.[slot - 1];
          if (image) {
            const figure = el("figure"), photo = el("img");
            photo.src = img.src + "&figure=" + slot;
            photo.alt = image.alt;
            photo.loading = "lazy";
            photo.width = 960;
            photo.height = 540;
            figure.append(photo, el("figcaption", image.caption + " " + illustrationCredit));
            preview.append(figure);
          }
        }
      };
      renderPreview();
      const switchView = button("Chỉnh sửa bài", () => {
        edit.hidden = !edit.hidden;
        preview.hidden = !edit.hidden;
        switchView.textContent = edit.hidden ? "Chỉnh sửa bài" : "Xem trước";
        if (edit.hidden) renderPreview();
        else title.control.focus();
      });
      card.append(img, el("h3", "Nguồn đối chiếu"), refs, switchView, preview, edit, counter, check);
      actions.append(
        save,
        approve,
        button("Từ chối", () => run("reject")),
      );
    }
    card.append(actions, alert);
  }
}
