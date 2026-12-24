import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const sourceDir = fileURLToPath(new URL("../src", import.meta.url));

/** Live I/O boundary files explicitly allowed to touch prompts/OpenCode Go/timers. */
const LIVE_BOUNDARY_FILES = new Set(["prompts.ts", "opencode.ts", "live.ts", "tools.ts", "investors.ts", "index.ts"]);

const forbidden = [
  /\bMath\.random\b/,
  /\bDate\.now\b/,
  /\bnew Date\b/,
  /\bfetch\s*\(/,
  /node:fs/,
  /node:http/,
  /node:https/,
  /from ["']fs["']/,
  /\bprocess\.env\b/,
  /opencode/i,
  /mistral/i,
  /setTimeout\s*\(/,
  /setInterval\s*\(/,
];

const forbiddenEverywhere = [/\bMath\.random\b/, /\bprocess\.env\b/];

describe("orchestrator replay purity", () => {
  it("keeps the replay orchestrator free of clock, network, filesystem, or live model clients", () => {
    const files = walk(sourceDir)
      .filter((file) => file.endsWith(".ts"))
      .filter((file) => !LIVE_BOUNDARY_FILES.has(basename(file)));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const pattern of forbidden) {
        expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
      }
    }
  });

  it("never reads process.env or Math.random anywhere in src", () => {
    const files = walk(sourceDir).filter((file) => file.endsWith(".ts"));
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const pattern of forbiddenEverywhere) {
        expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}
