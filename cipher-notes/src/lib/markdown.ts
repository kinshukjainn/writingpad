import GithubSlugger from "github-slugger";

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Iterates lines, flagging those inside fenced code blocks (fence lines included). */
export function forEachLine(
  md: string,
  fn: (line: string, index: number, inCode: boolean) => void,
): void {
  const lines = md.split("\n");
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = FENCE.exec(line);
    if (fence) {
      fn(line, i, true);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) {
        const rest = line.slice(line.indexOf(m[1]) + m[1].length);
        if (rest.trim() === "") fence = null;
      }
    } else if (m) {
      fence = m[1];
      fn(line, i, true);
    } else {
      fn(line, i, false);
    }
  }
}

const INLINE_CODE_SPLIT = /(`+[^`]*?`+)/g;

function mapOutsideInlineCode(line: string, fn: (s: string) => string): string {
  return line
    .split(INLINE_CODE_SPLIT)
    .map((part, i) => (i % 2 === 1 ? part : fn(part)))
    .join("");
}

export function stripCode(md: string): string {
  const out: string[] = [];
  forEachLine(md, (line, _i, inCode) => {
    out.push(inCode ? "" : line.replace(/`+[^`]*?`+/g, " "));
  });
  return out.join("\n");
}

const TAG_RE = /(^|[\s(,])#([\p{L}][\p{L}\p{N}_\-/]*)/gu;

export function extractTags(md: string): string[] {
  const set = new Set<string>();
  for (const m of stripCode(md).matchAll(TAG_RE)) {
    const tag = m[2].toLowerCase().replace(/[/-]+$/, "");
    if (tag) set.add(tag);
  }
  return [...set];
}

const WIKI = /\[\[([^[\]\n|]+?)(?:\|([^[\]\n]+?))?\]\]/g;

export function extractWikiTargets(md: string): string[] {
  const set = new Set<string>();
  for (const m of stripCode(md).matchAll(WIKI)) set.add(m[1].trim().toLowerCase());
  return [...set];
}

function encodeWikiTarget(t: string): string {
  return encodeURIComponent(t).replace(/\(/g, "%28").replace(/\)/g, "%29");
}

/** Turns [[Target]] / [[Target|Alias]] into markdown links with a wiki: scheme. Line count is preserved. */
export function preprocessWikiLinks(md: string): string {
  if (!md.includes("[[")) return md;
  const out: string[] = [];
  forEachLine(md, (line, _i, inCode) => {
    if (inCode || !line.includes("[[")) {
      out.push(line);
      return;
    }
    out.push(
      mapOutsideInlineCode(line, (s) =>
        s.replace(WIKI, (_m, target: string, alias?: string) => {
          const label = (alias ?? target).trim().replace(/([[\]])/g, "\\$1");
          return `[${label}](wiki:${encodeWikiTarget(target.trim())})`;
        }),
      ),
    );
  });
  return out.join("\n");
}

export function inlineText(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_~`]/g, "")
    .trim();
}

export interface Heading {
  level: number;
  text: string;
  slug: string;
  line: number;
}

export function extractHeadings(md: string): Heading[] {
  const slugger = new GithubSlugger();
  const out: Heading[] = [];
  forEachLine(md, (line, i, inCode) => {
    if (inCode) return;
    const m = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) return;
    const text = inlineText(m[2]);
    if (!text) return;
    out.push({ level: m[1].length, text, slug: slugger.slug(text), line: i });
  });
  return out;
}

function stripFences(md: string): string {
  const out: string[] = [];
  forEachLine(md, (line, _i, inCode) => out.push(inCode ? "" : line));
  return out.join("\n");
}

export function plainText(md: string): string {
  return stripFences(md)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/^\s*\|?[\s:|-]*-[\s:|-]*$/gm, " ")
    .replace(/\*\*|__|~~|[*`]/g, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function countWords(md: string): number {
  const m = plainText(md).match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu);
  return m ? m.length : 0;
}

export interface DocStats {
  words: number;
  chars: number;
  lines: number;
  readingMinutes: number;
  tasksTotal: number;
  tasksDone: number;
}

export function docStats(md: string): DocStats {
  const words = countWords(md);
  let tasksTotal = 0;
  let tasksDone = 0;
  forEachLine(md, (line, _i, inCode) => {
    if (inCode) return;
    const m = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/.exec(line);
    if (m) {
      tasksTotal++;
      if (m[1] !== " ") tasksDone++;
    }
  });
  return {
    words,
    chars: md.length,
    lines: md ? md.split("\n").length : 0,
    readingMinutes: Math.max(1, Math.ceil(words / 230)),
    tasksTotal,
    tasksDone,
  };
}

const TASK_LINE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/;

/** Toggles the checkbox on a 0-based line. Returns the original string when there is none. */
export function toggleTaskAtLine(md: string, lineIndex: number): string {
  const lines = md.split("\n");
  const line = lines[lineIndex];
  if (line == null) return md;
  const m = TASK_LINE.exec(line);
  if (!m) return md;
  lines[lineIndex] = m[1] + (m[2] === " " ? "x" : " ") + m[3] + line.slice(m[0].length);
  return lines.join("\n");
}
