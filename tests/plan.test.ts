// Plan parsing checks for plan.ts — run: npm test
import { strict as assert } from "node:assert";
import { cleanStepText, displayStep, extractSteps, markDone } from "../plan.ts";

const plan = [
  "Here is what I found.",
  "",
  "Plan:",
  "1. Read the config loader",
  "2. Patch `src/loader.ts` to handle the new key",
  "",
  "### Open questions",
  "1. Should the old key stay supported?",
].join("\n");

// The list ends at the first line that is not a numbered item: a trailing
// numbered section must not become a step, or the plan never completes.
const steps = extractSteps(plan);
assert.equal(steps.length, 2);
assert.equal(steps[1]!.text, "Patch src/loader.ts to handle the new key");

// Sub-bullets of a step do not end the list; the next step still counts.
const withSub = extractSteps([
  "Plan:",
  "1. Read the loader",
  "   - note the retry path",
  "2. Patch the loader",
  "3. Run the tests",
].join("\n"));
assert.equal(withSub.length, 3);

// Prose before, between and after the steps, and a code fence, keep the plan.
assert.equal(extractSteps("Plan:\nLet me walk through this in three steps:\n1. Read the loader\n2. Patch the loader\n3. Run the tests").length, 3);
assert.equal(extractSteps("Plan:\n1. Read the loader\nThen I will patch it.\n2. Patch the loader").length, 2);
assert.equal(extractSteps("Plan:\n1. Read the loader\n```bash\nnpm test\n```\n2. Run the tests").length, 2);

// A plan indented as a whole still parses: nesting is relative, not absolute.
assert.equal(extractSteps("Plan:\n  1. Read the loader\n  2. Patch the loader").length, 2);

// A nested numbered list is part of its parent step.
assert.equal(extractSteps("Plan:\n1. Refactor loader:\n   1. Split parse()\n   2. Split render()\n2. Run tests").length, 2);

// No header, no steps.
assert.equal(extractSteps("1. not a plan\n2. nope").length, 0);

// Whole text is kept: the model executes this string, the widget shortens it.
const long = "Refactor the authentication middleware to use the new token store";
const [longStep] = extractSteps(`Plan:\n1. ${long}`);
assert.equal(longStep!.text, long);
assert.equal(displayStep(long).length, 50);
assert.ok(displayStep(long).endsWith("..."));

// Whitespace collapsed, first letter capitalised, and the verb kept: this
// string is the instruction the model executes.
assert.equal(cleanStepText("use  the   editor to fix x"), "Use the editor to fix x");
assert.equal(cleanStepText("Remove the deprecated flag"), "Remove the deprecated flag");

// markDone only counts known, not-yet-done steps.
const done = markDone("done [DONE:1] and [DONE:9]", steps);
assert.equal(done, 1);
assert.equal(steps[0]!.completed, true);
assert.equal(markDone("[DONE:1]", steps), 0); // already completed
