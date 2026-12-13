type Story = { title: string; url: string; source: string; topic: string; date: string };
type Article = { slug: string; title: string; topic: string };
export async function loadReading(section: HTMLElement) {
  const response = await fetch("/api/home-reading");
  if (!response.ok) return;
  const data = (await response.json()) as { stories: Story[]; articles: Article[] };
  const news = section.querySelector<HTMLElement>(".home-news")!;
  const grid = news.querySelector(".home-news-grid")!;
  const date = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  for (const item of data.stories.slice(0, 6)) {
    if (!item.url.startsWith("https://")) continue;
    const a = document.createElement("a"),
      source = document.createElement("small"),
      title = document.createElement("strong");
    a.href = item.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    source.textContent = item.source + " · " + date.format(new Date(item.date));
    title.textContent = item.title + " ↗";
    a.append(source, title);
    grid.append(a);
  }
  news.hidden = !grid.childElementCount;
  const articles = section.querySelector(".home-article-grid")!;
  for (const item of data.articles.slice(0, 3).reverse()) {
    const a = document.createElement("a"),
      img = document.createElement("img"),
      title = document.createElement("strong");
    a.href = "/bai-viet/" + item.slug;
    img.src = "/article-covers/" + item.slug + ".webp";
    img.width = 960;
    img.height = 540;
    img.className = "home-art";
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    title.textContent = item.title;
    a.append(img, title);
    articles.prepend(a);
    if (articles.childElementCount > 3) articles.lastElementChild?.remove();
  }
}
