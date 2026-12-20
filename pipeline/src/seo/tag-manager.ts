import { TAG_MANAGER_URL } from "../../../shared/tag-manager.ts";
import { CANONICAL_ORIGIN } from "./copy.ts";

const tag = `<script async src="${TAG_MANAGER_URL}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>`;

// Only public production pages opt in. The underlying app shell is also
// served to rangers and people submitting private reports.
export function withTagManager(html: string, url: string): string {
  if (new URL(url).origin !== CANONICAL_ORIGIN) return html;
  return html.replace(/<head>\s*(?:<meta charset="utf-8"\s*\/?>)?/i, "$&\n" + tag);
}
