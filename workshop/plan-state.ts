import { run } from "./run.ts";
import { readText, writeText } from "./repository.ts";

interface Step {
  readonly number: string;
  readonly title: string;
  readonly commands: readonly string[];
}

function parseSteps(plan: string): Step[] {
  const steps: Step[] = [];
  let current: { number: string; title: string; commands: string[] } | undefined;
  for (const line of plan.split("\n")) {
    const heading = /^- \[[ x]\] (\d+)\. (.+)$/.exec(line);
    if (heading !== null) {
      current = { number: heading[1] ?? "", title: heading[2] ?? "", commands: [] };
      steps.push(current);
      continue;
    }
    const done = /^\s+- Done when: (.+)$/.exec(line);
    if (current !== undefined && done !== null) {
      for (const command of (done[1] ?? "").matchAll(/`([^`]+)`/g)) {
        current.commands.push(command[1] ?? "");
      }
    }
  }
  return steps;
}

function passes(step: Step): boolean {
  if (step.commands.length === 0) {
    return false;
  }
  return step.commands.every((command) => {
    const [program = "", ...args] = command.split(" ");
    return run(program, args).ok;
  });
}

const plan = readText("PLAN.md");
const steps = parseSteps(plan);
const states = steps.map((step) => ({ step, done: passes(step) }));
const ticked = plan.replace(/^- \[[ x]\] (\d+)\. /gm, (_, number: string) => `- [${states.find((state) => state.step.number === number)?.done === true ? "x" : " "}] ${number}. `);
if (ticked !== plan) {
  writeText("PLAN.md", ticked);
}
console.log(`${states.filter((state) => state.done).length} of ${states.length} steps pass their check`);
console.log(states.map((state) => `${state.done ? "done" : "open"}  ${state.step.number}. ${state.step.title}`).join("\n"));
const next = states.find((state) => !state.done);
console.log(next === undefined ? "Nothing left." : `Next: ${next.step.number}. ${next.step.title}`);
