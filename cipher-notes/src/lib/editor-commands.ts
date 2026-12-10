/**
 * Pure text transformations for the markdown editor. Each returns an Edit that
 * replaces [from, to) with `insert` and then selects [selStart, selEnd).
 * Applying them through execCommand keeps the browser's native undo stack.
 */

export interface Edit {
  from: number;
  to: number;
  insert: string;
  selStart: number;
  selEnd: number;
}

export interface Sel {
  value: string;
  start: number;
  end: number;
}

export function lineStart(v: string, pos: number): number {
  return v.lastIndexOf("\n", pos - 1) + 1;
}

export function lineEnd(v: string, pos: number): number {
  const i = v.indexOf("\n", pos);
  return i === -1 ? v.length : i;
}

/** Applies an edit to a textarea, preserving native undo where supported. */
export function applyEdit(ta: HTMLTextAreaElement, e: Edit): void {
  ta.focus();
  ta.setSelectionRange(e.from, e.to);
  let ok = e.insert === "" && e.from === e.to;
  if (!ok) {
    try {
      ok = e.insert === "" ? document.execCommand("delete") : document.execCommand("insertText", false, e.insert);
    } catch {
      ok = false;
    }
  }
  if (!ok) {
    // Fallback for browsers without execCommand support in textareas.
    ta.setRangeText(e.insert, e.from, e.to, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  ta.setSelectionRange(e.selStart, e.selEnd);
}

/* ----------------------------------------------------------------- inline */

export function wrap({ value, start, end }: Sel, before: string, after = before, placeholder = "text"): Edit {
  const selected = value.slice(start, end);
  // Toggle off when the selection is already wrapped.
  if (value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after) {
    return {
      from: start - before.length,
      to: end + after.length,
      insert: selected,
      selStart: start - before.length,
      selEnd: end - before.length,
    };
  }
  if (selected.startsWith(before) && selected.endsWith(after) && selected.length >= before.length + after.length) {
    const inner = selected.slice(before.length, selected.length - after.length);
    return { from: start, to: end, insert: inner, selStart: start, selEnd: start + inner.length };
  }
  const text = selected || placeholder;
  return {
    from: start,
    to: end,
    insert: before + text + after,
    selStart: start + before.length,
    selEnd: start + before.length + text.length,
  };
}

const URL_RE = /^(https?:\/\/|mailto:)\S+$/i;

export function link({ value, start, end }: Sel): Edit {
  const selected = value.slice(start, end);
  if (URL_RE.test(selected.trim())) {
    const insert = `[](${selected.trim()})`;
    return { from: start, to: end, insert, selStart: start + 1, selEnd: start + 1 };
  }
  const text = selected || "link text";
  const insert = `[${text}](https://)`;
  const urlStart = start + text.length + 3;
  return selected
    ? { from: start, to: end, insert, selStart: urlStart, selEnd: urlStart + 8 }
    : { from: start, to: end, insert, selStart: start + 1, selEnd: start + 1 + text.length };
}

export function wikiLink({ value, start, end }: Sel): Edit {
  const selected = value.slice(start, end);
  const text = selected || "Note title";
  return { from: start, to: end, insert: `[[${text}]]`, selStart: start + 2, selEnd: start + 2 + text.length };
}

/* ------------------------------------------------------------ line-based */

function selectedLines({ value, start, end }: Sel) {
  const from = lineStart(value, start);
  const adjEnd = end > start && value[end - 1] === "\n" ? end - 1 : end;
  const to = lineEnd(value, adjEnd);
  return { from, to, lines: value.slice(from, to).split("\n") };
}

const LIST_PREFIX = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?|#{1,6}\s+)?/;

function finishLines(sel: Sel, from: number, to: number, out: string[], singleDelta?: number): Edit {
  const insert = out.join("\n");
  if (sel.start === sel.end && out.length === 1 && singleDelta !== undefined) {
    const caret = Math.max(from, Math.min(from + insert.length, sel.start + singleDelta));
    return { from, to, insert, selStart: caret, selEnd: caret };
  }
  return { from, to, insert, selStart: from, selEnd: from + insert.length };
}

export type ListKind = "bullet" | "number" | "task" | "quote";

export function toggleList(sel: Sel, kind: ListKind): Edit {
  const { from, to, lines } = selectedLines(sel);
  const test: Record<ListKind, RegExp> = {
    bullet: /^\s*[-*+]\s+(?!\[[ xX]\])/,
    number: /^\s*\d+[.)]\s+/,
    task: /^\s*[-*+]\s+\[[ xX]\]\s+/,
    quote: /^\s*>\s?/,
  };
  const nonEmpty = lines.filter((l) => l.trim());
  const allHave = nonEmpty.length > 0 && nonEmpty.every((l) => test[kind].test(l));
  let n = 0;
  const out = lines.map((l) => {
    if (!l.trim() && lines.length > 1) return l;
    const m = LIST_PREFIX.exec(l);
    const indent = m?.[1] ?? "";
    const body = l.slice(m?.[0].length ?? 0);
    if (allHave) return indent + body;
    n++;
    const prefix = kind === "bullet" ? "- " : kind === "number" ? `${n}. ` : kind === "task" ? "- [ ] " : "> ";
    return indent + prefix + body;
  });
  const delta = out[0].length - lines[0].length;
  return finishLines(sel, from, to, out, delta);
}

export function setHeading(sel: Sel, level: number): Edit {
  const { from, to, lines } = selectedLines(sel);
  const hashes = "#".repeat(level) + " ";
  const allSame = lines.every((l) => l.startsWith(hashes) && !l.startsWith(hashes.trim() + "#"));
  const out = lines.map((l) => {
    const body = l.replace(/^#{1,6}\s+/, "");
    return allSame ? body : hashes + body;
  });
  return finishLines(sel, from, to, out, out[0].length - lines[0].length);
}

export function indent(sel: Sel, outdent: boolean): Edit {
  const { value, start, end } = sel;
  if (!outdent && start === end) {
    // Plain tab at caret; in list items indent the whole line instead.
    const ls = lineStart(value, start);
    const line = value.slice(ls, lineEnd(value, start));
    if (!/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) return { from: start, to: end, insert: "  ", selStart: start + 2, selEnd: start + 2 };
  }
  const { from, to, lines } = selectedLines(sel);
  const out = lines.map((l) => (outdent ? l.replace(/^( {1,2}|\t)/, "") : "  " + l));
  return finishLines(sel, from, to, out, out[0].length - lines[0].length);
}

/** Continues lists / quotes on Enter. Returns null to let the browser handle it. */
export function continueList({ value, start, end }: Sel): Edit | null {
  if (start !== end) return null;
  const ls = lineStart(value, start);
  const le = lineEnd(value, start);
  const line = value.slice(ls, start);
  const m = /^(\s*)(?:([-*+])\s+(\[[ xX]\]\s+)?|(\d+)([.)])\s+|(>)\s?)/.exec(line);
  if (!m) return null;
  const [prefix, ind, bullet, task, num, numSep, quote] = m;
  const content = line.slice(prefix.length);
  if (!content.trim() && start === le) {
    // Empty item → end the list, leaving a blank line so the next paragraph
    // isn't swallowed into the last list item (markdown lazy continuation).
    const prevLineHasText = ls > 1 && value[ls - 2] !== "\n";
    const insert = prevLineHasText ? "\n" : "";
    return { from: ls, to: le, insert, selStart: ls + insert.length, selEnd: ls + insert.length };
  }
  let next = ind;
  if (bullet) next += `${bullet} ${task ? "[ ] " : ""}`;
  else if (num) next += `${Number(num) + 1}${numSep} `;
  else if (quote) next += "> ";
  const insert = "\n" + next;
  return { from: start, to: start, insert, selStart: start + insert.length, selEnd: start + insert.length };
}

export function toggleTaskAtCaret({ value, start }: Sel): Edit {
  const ls = lineStart(value, start);
  const le = lineEnd(value, start);
  const line = value.slice(ls, le);
  let out: string;
  const task = /^(\s*[-*+]\s+\[)([ xX])(\])/.exec(line);
  if (task) out = task[1] + (task[2] === " " ? "x" : " ") + task[3] + line.slice(task[0].length);
  else {
    const list = /^(\s*)([-*+]|\d+[.)])\s+/.exec(line);
    out = list ? `${list[1]}- [ ] ${line.slice(list[0].length)}` : `- [ ] ${line}`;
  }
  const caret = Math.max(ls, start + (out.length - line.length));
  return { from: ls, to: le, insert: out, selStart: caret, selEnd: caret };
}

export function insertBlock({ value, start, end }: Sel, block: string, cursorOffset?: number): Edit {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before.length === 0 || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after.startsWith("\n") ? "" : "\n";
  const insert = lead + block + trail;
  const caret = start + lead.length + (cursorOffset ?? block.length);
  return { from: start, to: end, insert, selStart: caret, selEnd: caret };
}

export function codeBlock(sel: Sel): Edit {
  const selected = sel.value.slice(sel.start, sel.end);
  if (selected.includes("\n") || selected) {
    return insertBlock(sel, "```\n" + selected + "\n```", 3);
  }
  return insertBlock(sel, "```\n\n```", 4);
}

export const TABLE_TEMPLATE = "| Column | Column |\n| --- | --- |\n| Cell | Cell |";

/** Returns { line, col } (1-based) for a caret position. */
export function caretLineCol(value: string, pos: number): { line: number; col: number } {
  let line = 1;
  let last = -1;
  for (let i = 0; i < pos; i++) {
    if (value.charCodeAt(i) === 10) {
      line++;
      last = i;
    }
  }
  return { line, col: pos - last };
}

export function offsetOfLine(value: string, lineIndex: number): number {
  let pos = 0;
  for (let i = 0; i < lineIndex; i++) {
    const n = value.indexOf("\n", pos);
    if (n === -1) return value.length;
    pos = n + 1;
  }
  return pos;
}
