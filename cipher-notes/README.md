# Cipher Notes

A private, single-user markdown notebook. Local-first, optionally encrypted at rest, and a "security panel" interface with light and dark themes.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · lucide-react · react-icons · react-markdown

---

## Deploy to Vercel

### Option A — GitHub + Vercel dashboard (recommended)

```bash
cd cipher-notes
git init && git add -A && git commit -m "Cipher Notes"
git branch -M main
git remote add origin https://github.com/<you>/cipher-notes.git
git push -u origin main
```

Then go to **vercel.com/new**, import the repo and click **Deploy**. Vercel detects Next.js automatically, so you don't need to set environment variables or change any settings.

### Option B — Vercel CLI

```bash
cd cipher-notes
npm install
npx vercel          # first run links the project and creates a preview
npx vercel --prod   # production deployment
```

## Run locally

```bash
npm install
npm run dev         # http://localhost:3000
npm run build && npm start   # production build
```

Requires Node.js 20.9 or newer.

---

## How your data is handled

- **There is no server and no database.** Notes live in your browser's IndexedDB. If IndexedDB isn't available, the app falls back to localStorage, and then to memory, with a warning.
- **Single user by design.** Each browser profile is its own vault. A Content-Security-Policy restricts `connect-src` to the app's own origin, so the page can't send your notes anywhere.
- **Optional encryption at rest:** set a passphrase in **Settings → Security**.
  - Each record (note, folder list, version history) is sealed separately with **AES-256-GCM** and a random 96-bit IV.
  - The key is derived with **PBKDF2-SHA256, 600,000 iterations**, using a random 128-bit salt.
  - The key exists only in memory. Locking the vault clears the key and every decrypted note, in all open tabs.
  - Enabling or disabling encryption, or changing the passphrase, re-encrypts everything in **one atomic IndexedDB transaction**. A crash leaves either all old data or all new data, never a mix.
  - The vault can auto-lock after inactivity or when the tab is hidden. Failed unlocks trigger an exponential back-off.
  - **There's no recovery.** If you forget the passphrase, the data can't be read. Export backups regularly.
- **Security headers:** CSP, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, HSTS, COOP/CORP, and a restrictive `Permissions-Policy`.

> Backups (`.json` / `.zip`) are exported as **plaintext** so you can open them anywhere. Store them somewhere safe.

## Reliability

- Writes are debounced, serialized and retried with exponential back-off, so a slow write can't overwrite a newer one.
- Pending edits are flushed when the tab is hidden, closed or locked. If an unsaved write is still pending, the browser warns before you leave.
- **Version history:** the app takes a snapshot automatically for every 5-minute editing window, and you can add one manually with `Ctrl/⌘ S`. It keeps up to 60 versions per note, with a line diff and one-click restore. Restoring saves the current state first.
- Notes in Trash are kept for 30 days. Trashing and archiving can be undone from the toast.
- Tabs stay in sync through `BroadcastChannel`.
- Error boundaries isolate the markdown renderer and the editor. A corrupt record is skipped and reported rather than crashing the app.
- If storage itself fails, the crash screen offers a raw-storage emergency export.
- The app asks the browser for persistent storage so your notes aren't evicted.

## Features

| Area | What you get |
| --- | --- |
| Editor | Write / Split / Read views with synced scrolling. Formatting toolbar and shortcuts. Lists and checklists continue when you press Enter. Tab indents. Pasting a URL over selected text makes a link. The textarea keeps the browser's own undo history. |
| Markdown | GitHub-Flavored Markdown (tables, task lists, strikethrough, autolinks). Syntax highlighting, copy button on code blocks, line breaks preserved, heading anchors. Raw HTML is never rendered, which prevents XSS. |
| Linking | `[[Note title]]` wiki links with autocomplete. Clicking a link to a missing note creates it. A backlinks panel shows what links here. |
| Organisation | Folders (drag a note onto one to file it), nested `#tags/like/this`, Pinned, Archive, Trash. |
| Search | Instant ranked search with `#tag` filters, `"exact phrases"` and highlighted matches. |
| Navigation | Command palette (`Ctrl/⌘ K`), outline panel, focus mode, an inspector with stats and task progress. |
| Import / export | Export a single note as `.md`, everything as a `.md` zip with front matter, or a full JSON backup. Import `.md`, `.txt` or `.json` by picking files or dragging them onto the window. |
| UI | Light, dark and system themes with no flash on load. Responsive layout from phone to ultrawide. Respects reduced-motion settings. Keyboard-first. |

## Keyboard shortcuts

| Action | Keys |
| --- | --- |
| Command palette | `Ctrl/⌘ K` |
| New note | `Alt N` |
| Search | `/` or `Ctrl/⌘ ⇧ F` |
| Save + snapshot | `Ctrl/⌘ S` |
| Cycle view | `Ctrl/⌘ E` |
| Focus mode | `Ctrl/⌘ \` |
| Inspector | `Ctrl/⌘ .` |
| Version history | `Ctrl/⌘ ⇧ H` |
| Lock vault | `Ctrl/⌘ ⇧ L` |
| Bold / Italic / Strike | `Ctrl/⌘ B` / `I` / `⇧ X` |
| Link | `Ctrl/⌘ ⇧ K` |
| Headings | `Ctrl/⌘ ⌥ 1–3` |
| Numbered / bullet / task list | `Ctrl/⌘ ⇧ 7 / 8 / 9` |
| Toggle task | `Ctrl/⌘ Enter` |

## Project layout

```
src/
  app/            layout (fonts, theme bootstrap), page, globals.css (design tokens), icon
  components/     App shell, LockScreen, Workspace (state + actions), Sidebar, NoteList,
                  Editor, MarkdownView, Inspector, CommandPalette, Settings, History, UI kit
  lib/            crypto (WebCrypto), db (IndexedDB/localStorage/memory), repo (envelopes),
                  persister (write queue), markdown utils, editor commands, search, diff, io
```
