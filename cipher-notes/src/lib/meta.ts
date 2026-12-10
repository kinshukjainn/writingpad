import { countWords, extractTags, extractWikiTargets, plainText } from "./markdown";
import type { Note } from "./types";

export interface NoteMeta {
  tags: string[];
  links: string[];
  words: number;
  snippet: string;
  lowerTitle: string;
  lowerBody: string;
}

const cache = new WeakMap<Note, NoteMeta>();
const byContent = new Map<string, Omit<NoteMeta, "lowerTitle">>();

/** Derived data for a note, cached per object and per content string. */
export function getMeta(note: Note): NoteMeta {
  const hit = cache.get(note);
  if (hit) return hit;
  let base = byContent.get(note.content);
  if (!base) {
    const plain = plainText(note.content);
    base = {
      tags: extractTags(note.content),
      links: extractWikiTargets(note.content),
      words: countWords(note.content),
      snippet: plain.slice(0, 180),
      lowerBody: note.content.toLowerCase(),
    };
    if (byContent.size > 2000) byContent.clear();
    byContent.set(note.content, base);
  }
  const meta: NoteMeta = { ...base, lowerTitle: note.title.toLowerCase() };
  cache.set(note, meta);
  return meta;
}

export function displayTitle(note: Pick<Note, "title">): string {
  return note.title.trim() || "Untitled";
}
