export type DiffLine = { type: "same" | "add" | "del"; text: string };

const MAX_LINES = 2000;

/** Line-level LCS diff from `a` (old) to `b` (new). Falls back to a coarse diff for huge inputs. */
export function diffLines(a: string, b: string): DiffLine[] {
  const A = a.split("\n");
  const B = b.split("\n");
  if (A.length > MAX_LINES || B.length > MAX_LINES) {
    return [...A.map((text) => ({ type: "del" as const, text })), ...B.map((text) => ({ type: "add" as const, text }))];
  }
  // Trim common prefix/suffix to keep the table small.
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length - 1;
  let endB = B.length - 1;
  while (endA >= start && endB >= start && A[endA] === B[endB]) {
    endA--;
    endB--;
  }
  const a2 = A.slice(start, endA + 1);
  const b2 = B.slice(start, endB + 1);
  const n = a2.length;
  const m = b2.length;
  const dp = new Uint32Array((n + 1) * (m + 1));
  const w = m + 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a2[i] === b2[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const out: DiffLine[] = A.slice(0, start).map((text) => ({ type: "same", text }));
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a2[i] === b2[j]) {
      out.push({ type: "same", text: a2[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
      out.push({ type: "del", text: a2[i++] });
    } else {
      out.push({ type: "add", text: b2[j++] });
    }
  }
  while (i < n) out.push({ type: "del", text: a2[i++] });
  while (j < m) out.push({ type: "add", text: b2[j++] });
  for (const text of A.slice(endA + 1)) out.push({ type: "same", text });
  return out;
}
