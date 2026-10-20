export interface RobotsDecision {
  allow: boolean;
  delayMs: number;
}

interface Rule {
  allow: boolean;
  path: string;
}

interface Group {
  agents: string[];
  rules: Rule[];
  delaySec: number | null;
}

/**
 * robots.txt for one URL. The FireTrace group wins over `*`. The longest matching
 * path wins. An empty Disallow allows everything. A missing file is treated by the caller.
 */
export function robotsDecision(body: string, target: URL, agent = "FireTrace", floorMs = 1500): RobotsDecision {
  const groups = parseGroups(body);
  const wanted = agent.toLowerCase();
  const specific = groups.filter((group) => group.agents.some((name) => name !== "*" && wanted.includes(name)));
  const star = groups.filter((group) => group.agents.includes("*"));
  const chosen = specific.length > 0 ? specific : star;
  const path = `${target.pathname}${target.search}`;
  let winner: { allow: boolean; length: number } | null = null;
  let delaySec = 0;
  for (const group of chosen) {
    if (group.delaySec != null) delaySec = Math.max(delaySec, group.delaySec);
    for (const rule of group.rules) {
      if (!ruleMatches(rule.path, path)) continue;
      const length = rule.path.length;
      if (!winner || length > winner.length) winner = { allow: rule.allow, length };
    }
  }
  const delayMs = Math.min(8_000, Math.max(floorMs, Math.round(delaySec * 1000)));
  return { allow: winner ? winner.allow : true, delayMs };
}

function parseGroups(body: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) {
      current = null;
      continue;
    }
    const split = line.indexOf(":");
    if (split < 0) continue;
    const key = line.slice(0, split).trim().toLowerCase();
    const value = line.slice(split + 1).trim();
    if (key === "user-agent") {
      const agent = value.toLowerCase();
      if (!current || current.rules.length > 0 || current.delaySec != null) {
        current = { agents: [agent], rules: [], delaySec: null };
        groups.push(current);
      } else current.agents.push(agent);
      continue;
    }
    if (!current) continue;
    if (key === "disallow" || key === "allow") {
      current.rules.push({ allow: key === "allow", path: value });
      continue;
    }
    if (key === "crawl-delay") {
      const delay = Number(value);
      if (Number.isFinite(delay) && delay >= 0) current.delaySec = delay;
    }
  }
  return groups;
}

function ruleMatches(rule: string, path: string): boolean {
  if (!rule) return false;
  const pattern = rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${pattern}`).test(path);
}
