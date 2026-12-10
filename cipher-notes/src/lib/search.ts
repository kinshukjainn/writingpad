import type { NoteMeta } from "./meta";

export interface ParsedQuery {
  terms: string[];
  tags: string[];
  empty: boolean;
}

export function parseQuery(q: string): ParsedQuery {
  const terms: string[] = [];
  const tags: string[] = [];
  for (const m of q.matchAll(/"([^"]+)"|(\S+)/g)) {
    const tok = (m[1] ?? m[2] ?? "").toLowerCase();
    if (!tok) continue;
    if (!m[1] && tok.startsWith("#") && tok.length > 1) tags.push(tok.slice(1));
    else if (!m[1] && tok.startsWith("tag:") && tok.length > 4) tags.push(tok.slice(4));
    else terms.push(tok);
  }
  return { terms, tags, empty: terms.length === 0 && tags.length === 0 };
}

/** 0 = no match; higher = better. All terms and tags must match. */
export function scoreNote(meta: NoteMeta, q: ParsedQuery): number {
  for (const t of q.tags) {
    if (!meta.tags.some((x) => x === t || x.startsWith(t + "/") || x.startsWith(t))) return 0;
  }
  let score = 1;
  for (const term of q.terms) {
    const ti = meta.lowerTitle.indexOf(term);
    if (ti === 0) score += 14;
    else if (ti > 0) score += 9;
    else {
      const bi = meta.lowerBody.indexOf(term);
      if (bi < 0) return 0;
      score += 2;
    }
  }
  return score;
}

export function fuzzyScore(text: string, query: string): number {
  if (!query) return 1;
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  const idx = t.indexOf(q);
  if (idx >= 0) return 200 - Math.min(idx, 100) + (idx === 0 ? 100 : 0);
  let from = 0;
  let score = 0;
  let streak = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, from);
    if (found < 0) return 0;
    streak = found === from ? streak + 1 : 0;
    score += 1 + streak * 3 + (found === 0 || t[found - 1] === " " ? 4 : 0);
    from = found + 1;
  }
  return score;
}

/** Returns a short excerpt around the first match of any term. */
export function excerpt(body: string, terms: string[], radius = 60): string | null {
  const lower = body.toLowerCase();
  for (const t of terms) {
    const i = lower.indexOf(t);
    if (i >= 0) {
      const start = Math.max(0, i - radius);
      const end = Math.min(body.length, i + t.length + radius);
      return (start > 0 ? "…" : "") + body.slice(start, end).replace(/\s+/g, " ") + (end < body.length ? "…" : "");
    }
  }
  return null;
}
