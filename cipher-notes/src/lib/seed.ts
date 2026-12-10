import type { Note } from "./types";
import { uid } from "./utils";

const WELCOME = `Your notes live **only in this browser** — no server, no account, no tracking. Turn on the encrypted vault in **Settings → Security** and everything is sealed with AES‑256‑GCM before it touches disk.

## Quick start

- [x] Open this note
- [ ] Press \`Alt + N\` to create a note
- [ ] Press \`Ctrl/⌘ + K\` for the command palette
- [ ] Set a vault passphrase in **Settings → Security**
- [ ] Export a backup from **Settings → Data**

> Tip: click any checkbox in the preview — it updates the markdown source.

## What you can do

| Feature | How |
| --- | --- |
| Link notes | Type \`[[Markdown reference]]\` → [[Markdown reference]] |
| Tag notes | Write \`#ideas\` or \`#work/project\` anywhere |
| Search | \`Ctrl/⌘ + Shift + F\`, supports \`#tag\` and \`"exact phrases"\` |
| Version history | Every editing session is snapshotted automatically |
| Views | \`Ctrl/⌘ + E\` cycles Edit · Split · Read |
| Focus mode | \`Ctrl/⌘ + \\\` hides the side panels |
| Lock | \`Ctrl/⌘ + Shift + L\` seals the vault instantly |

## Keyboard formatting

\`Ctrl/⌘ + B\` bold · \`Ctrl/⌘ + I\` italic · \`Ctrl/⌘ + Shift + K\` link · \`Ctrl/⌘ + Enter\` toggle task · \`Tab\` indent

\`\`\`ts
// Code blocks are syntax highlighted and have a copy button
const vault = await repo.enableVault(passphrase);
\`\`\`

#welcome #getting-started
`;

const REFERENCE = `A compact reference for everything the renderer supports.

## Text

**Bold**, *italic*, ~~strikethrough~~, \`inline code\`, and [links](https://example.com).
Single line breaks are kept,
just like this.

## Lists

1. Ordered item
2. Another one
   - Nested bullet
   - [ ] Nested task

## Quote

> Simplicity is prerequisite for reliability.

## Table

| Left | Center | Right |
| :--- | :----: | ----: |
| a | b | c |

## Code

\`\`\`python
def greet(name: str) -> str:
    return f"hello, {name}"
\`\`\`

---

Back to [[Welcome to Cipher Notes|the welcome note]]. #reference
`;

export function seedNotes(): Note[] {
  const now = Date.now();
  return [
    {
      id: uid(),
      title: "Welcome to Cipher Notes",
      content: WELCOME,
      folderId: null,
      pinned: true,
      archived: false,
      trashedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: uid(),
      title: "Markdown reference",
      content: REFERENCE,
      folderId: null,
      pinned: false,
      archived: false,
      trashedAt: null,
      createdAt: now - 1000,
      updatedAt: now - 1000,
    },
  ];
}
