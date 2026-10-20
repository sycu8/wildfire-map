import { copy, loadLang, saveLang } from "./i18n.ts";

function isAboutPath(): boolean {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  return path === "/about";
}

/** Methodology page. The AHP index is explained here and is not a map layer. */
export function renderAbout(root: HTMLElement): void {
  let lang = loadLang();
  const paint = () => {
    const text = copy[lang];
    document.documentElement.lang = lang;
    document.title = text.aboutTitle;
    root.replaceChildren();
    const page = document.createElement("main");
    page.className = "about";
    page.dataset.testid = "about";

    const bar = document.createElement("div");
    bar.className = "about-bar";
    const home = document.createElement("a");
    home.className = "chip";
    home.href = "/";
    home.dataset.testid = "home-link";
    home.textContent = text.homeLink;
    const vi = document.createElement("button");
    vi.type = "button";
    vi.className = "chip";
    vi.dataset.lang = "vi";
    vi.dataset.testid = "lang-vi";
    vi.textContent = "VI";
    vi.setAttribute("aria-label", text.langVi);
    vi.setAttribute("aria-pressed", String(lang === "vi"));
    const en = document.createElement("button");
    en.type = "button";
    en.className = "chip";
    en.dataset.lang = "en";
    en.dataset.testid = "lang-en";
    en.textContent = "EN";
    en.setAttribute("aria-label", text.langEn);
    en.setAttribute("aria-pressed", String(lang === "en"));
    bar.append(home, vi, en);

    const title = document.createElement("h1");
    title.textContent = text.aboutTitle;
    const method = document.createElement("h2");
    method.textContent = text.aboutMethodTitle;
    const cite = document.createElement("p");
    cite.dataset.testid = "about-citation";
    cite.textContent = text.aboutMethodCite;
    const result = document.createElement("p");
    result.dataset.testid = "about-result";
    result.textContent = text.aboutMethodResult;
    page.append(bar, title, method, cite, result);
    root.append(page);
    for (const button of page.querySelectorAll<HTMLButtonElement>("[data-lang]")) {
      button.addEventListener("click", () => {
        const next = button.dataset.lang;
        if (next !== "vi" && next !== "en") return;
        lang = next;
        saveLang(lang);
        paint();
      });
    }
  };
  paint();
}

export function startAbout(root: HTMLElement): boolean {
  if (!isAboutPath()) return false;
  renderAbout(root);
  return true;
}
