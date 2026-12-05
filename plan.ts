/**
 * Plan parsing for pi-modes — pure, no pi imports, so it can be tested.
 *
 * The text of a step is the actual instruction the model is given back
 * (getEditContext and the settle continuation), so it is kept whole here and
 * only shortened where the widget draws it.
 */

export interface PlanStep {
  step: number;
  text: string;
  completed: boolean;
}

export function cleanStepText(text: string): string {
  const cleaned = text
    .replace(/\*{1,2}([^*]+)\*{1,2}/g, "$1") // bold/italic
    .replace(/`([^`]+)`/g, "$1") // inline code
    .replace(/\s+/g, " ")
    .trim();

  return cleaned.length > 0 ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : cleaned;
}

/** Shorten a step for the widget only; the model always gets the full text. */
export function displayStep(text: string, max = 50): string {
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

export function extractSteps(text: string): PlanStep[] {
  const items: PlanStep[] = [];
  const header = text.match(/\*{0,2}Plan:\*{0,2}\s*\n/i);
  if (!header) return items;

  const section = text.slice(text.indexOf(header[0]) + header[0].length);
  let baseIndent = -1;
  for (const line of section.split("\n")) {
    if (!line.trim()) continue; // blank lines inside a plan are fine
    const indent = line.length - line.trimStart().length;

    // A nested item is one indented deeper than the list itself — not any
    // indented line, since models often write plans with a couple of spaces.
    if (baseIndent >= 0 && indent > baseIndent && /^\d+[.)]\s/.test(line.trim())) continue;

    const match = /^\s*(\d+)[.)]\s+\*{0,2}([^*\n]+)/.exec(line);
    if (!match) {
      // A heading after the list ends the plan section, so a later
      // "### Open questions / 1. …" is not mistaken for a step. Anything else
      // — an intro sentence, prose between steps, a code fence — is part of
      // the plan and must not throw it away.
      if (baseIndent >= 0 && indent <= baseIndent && /^#{1,6}\s/.test(line)) break;
      continue;
    }
    if (baseIndent < 0) baseIndent = indent;

    const raw = match[2].trim().replace(/\*{1,2}$/, "").trim();
    if (raw.length <= 5 || raw.startsWith("`") || raw.startsWith("/") || raw.startsWith("-")) continue;
    const cleaned = cleanStepText(raw);
    if (cleaned.length < 3) continue;
    items.push({ step: items.length + 1, text: cleaned, completed: false });
  }
  return items;
}

export function markDone(text: string, steps: PlanStep[]): number {
  let count = 0;
  for (const m of text.matchAll(/\[DONE:(\d+)\]/gi)) {
    const n = Number(m[1]);
    const s = steps.find((s) => s.step === n);
    if (s && !s.completed) {
      s.completed = true;
      count++;
    }
  }
  return count;
}
