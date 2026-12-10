const MIRRORED = [
  "box-sizing",
  "width",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "font-style",
  "font-variant",
  "font-weight",
  "font-stretch",
  "font-size",
  "font-family",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "text-indent",
  "text-transform",
  "tab-size",
  "white-space",
  "overflow-wrap",
  "word-break",
] as const;

/** Pixel position of a caret offset inside a textarea, relative to its top-left corner. */
export function caretCoords(ta: HTMLTextAreaElement, pos: number): { top: number; left: number; height: number } {
  const cs = getComputedStyle(ta);
  const div = document.createElement("div");
  for (const p of MIRRORED) div.style.setProperty(p, cs.getPropertyValue(p));
  div.style.position = "absolute";
  div.style.visibility = "hidden";
  div.style.top = "0";
  div.style.left = "-99999px";
  div.style.height = "auto";
  div.style.overflow = "hidden";
  div.textContent = ta.value.slice(0, pos);
  const marker = document.createElement("span");
  marker.textContent = ta.value.slice(pos, pos + 1) || ".";
  div.appendChild(marker);
  document.body.appendChild(div);
  const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
  const result = { top: marker.offsetTop, left: marker.offsetLeft, height: lineHeight };
  div.remove();
  return result;
}
