// Runs the LIVE evals: Gemini with tools against the question set, next to the phone rules.
//
// Your Gemini key is asked for here, with the typing hidden, and handed to the test process
// through its environment ONLY. It is never printed, saved, or put in a file or your shell history.
// (If GEMINI_API_KEY is already set in your environment, that is used instead.)
//
//   node scripts/eval-gemini.mjs
//
// Optional settings (environment variables): EVAL_MODEL, EVAL_REPEATS, EVAL_DELAY_MS.
import { spawn } from "node:child_process";
import readline from "node:readline";

function askHidden(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (text) => {
      // Show the prompt itself, but draw a * for everything typed.
      if (text.startsWith(prompt) || text.includes("\n") || text.includes("\r")) rl.output.write(text);
      else rl.output.write("*".repeat(text.length));
    };
    rl.question(prompt, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

const key = process.env.GEMINI_API_KEY || (await askHidden("Paste your Gemini API key (hidden), then press Enter: "));
if (!key) {
  console.error("No key given, nothing run.");
  process.exit(1);
}
console.log("Running the live eval. It waits between calls to respect the free tier, so it takes a few minutes.\n");
const child = spawn("npx vitest run --config vitest.eval.config.ts", { shell: true, stdio: "inherit", env: { ...process.env, GEMINI_API_KEY: key } });
child.on("exit", (code) => process.exit(code ?? 1));
