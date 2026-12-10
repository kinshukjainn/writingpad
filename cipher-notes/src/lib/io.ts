import { strToU8, zipSync } from "fflate";
import { extractTags } from "./markdown";
import { normalizeFolder, normalizeNote } from "./repo";
import type { Backup, Folder, Note } from "./types";
import { safeFilename, uid } from "./utils";

export function buildBackup(notes: Note[], folders: Folder[]): Backup {
  return { app: "cipher-notes", version: 1, exportedAt: Date.now(), notes, folders };
}

export function backupBlob(b: Backup): Blob {
  return new Blob([JSON.stringify(b, null, 2)], { type: "application/json" });
}

function yamlString(s: string): string {
  return JSON.stringify(s);
}

export function noteToMarkdown(note: Note, folderName?: string): string {
  const tags = extractTags(note.content);
  const fm = [
    "---",
    `title: ${yamlString(note.title || "Untitled")}`,
    `created: ${new Date(note.createdAt).toISOString()}`,
    `updated: ${new Date(note.updatedAt).toISOString()}`,
    folderName ? `folder: ${yamlString(folderName)}` : null,
    tags.length ? `tags: [${tags.map(yamlString).join(", ")}]` : null,
    note.pinned ? "pinned: true" : null,
    "---",
    "",
  ].filter((l): l is string => l !== null);
  return fm.join("\n") + note.content;
}

export function markdownZip(notes: Note[], folders: Folder[]): Blob {
  const names = new Map(folders.map((f) => [f.id, f.name]));
  const used = new Set<string>();
  const files: Record<string, Uint8Array> = {};
  for (const n of notes) {
    const folder = n.trashedAt ? "_trash" : n.archived ? "_archive" : n.folderId ? safeFilename(names.get(n.folderId) ?? "") : "";
    const base = safeFilename(n.title, "Untitled");
    let path = (folder ? folder + "/" : "") + base + ".md";
    let i = 2;
    while (used.has(path.toLowerCase())) path = (folder ? folder + "/" : "") + `${base} (${i++}).md`;
    used.add(path.toLowerCase());
    files[path] = strToU8(noteToMarkdown(n, n.folderId ? names.get(n.folderId) : undefined));
  }
  const zipped = zipSync(files, { level: 6 });
  return new Blob([new Uint8Array(zipped)], { type: "application/zip" });
}

function parseFrontMatter(text: string): { data: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { data: {}, body: text };
  const data: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('"')) {
      try {
        v = JSON.parse(v) as string;
      } catch {
        v = v.slice(1, -1);
      }
    } else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
    data[kv[1].toLowerCase()] = v;
  }
  return { data, body: text.slice(m[0].length) };
}

function markdownFileToNote(name: string, text: string, folderIdByName: Map<string, string>): Note {
  const { data, body } = parseFrontMatter(text.replace(/\r\n/g, "\n"));
  let content = body;
  let title = data.title ?? "";
  const h1 = /^#\s+(.+)\n?/.exec(content);
  if (!title && h1) {
    title = h1[1].trim();
    content = content.slice(h1[0].length).replace(/^\n+/, "");
  }
  if (!title) title = name.replace(/\.(md|markdown|txt)$/i, "");
  const now = Date.now();
  const created = Date.parse(data.created ?? "");
  const updated = Date.parse(data.updated ?? "");
  return {
    id: uid(),
    title,
    content,
    folderId: data.folder ? folderIdByName.get(data.folder.toLowerCase()) ?? null : null,
    pinned: data.pinned === "true",
    archived: false,
    trashedAt: null,
    createdAt: Number.isFinite(created) ? created : now,
    updatedAt: Number.isFinite(updated) ? updated : now,
  };
}

export interface ImportResult {
  notes: Note[];
  folders: Folder[];
  errors: string[];
}

export async function parseImportFiles(files: File[], existingFolders: Folder[]): Promise<ImportResult> {
  const notes: Note[] = [];
  const folders: Folder[] = [];
  const errors: string[] = [];
  const folderIdByName = new Map(existingFolders.map((f) => [f.name.toLowerCase(), f.id]));

  for (const file of files) {
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error("file is larger than 25 MB");
      const text = await file.text();
      if (/\.json$/i.test(file.name)) {
        const parsed: unknown = JSON.parse(text);
        const obj = parsed as Partial<Backup>;
        const rawNotes: unknown[] = Array.isArray(parsed) ? parsed : Array.isArray(obj.notes) ? obj.notes : [];
        const rawFolders: unknown[] = !Array.isArray(parsed) && Array.isArray(obj.folders) ? obj.folders : [];
        if (rawNotes.length === 0 && rawFolders.length === 0) throw new Error("no notes found in JSON");
        for (const f of rawFolders) {
          const nf = normalizeFolder(f);
          if (nf) folders.push(nf);
        }
        for (const n of rawNotes) {
          const nn = normalizeNote(n);
          if (nn) notes.push(nn);
        }
      } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
        notes.push(markdownFileToNote(file.name, text, folderIdByName));
      } else {
        throw new Error("unsupported file type");
      }
    } catch (err) {
      errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { notes, folders, errors };
}
