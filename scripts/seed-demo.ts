#!/usr/bin/env bun
/**
 * Demo data seed entry point (root `bun run db:seed:demo -- [flags]`).
 * Runs apps/server/src/scripts/seed-demo with apps/server's environment
 * (`.env` / `.env.schema` via varlock); DATABASE_URL in the shell wins.
 * Flags: --reset [--yes], --only a,b, --ids-out <file>, --heartbeat, -v.
 * Docs: docs/TESTING.md.
 */
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const serverDir = resolve(import.meta.dirname, "../apps/server");
const child = spawn(
	"bun",
	["src/scripts/seed-demo/index.ts", ...process.argv.slice(2)],
	{ cwd: serverDir, stdio: "inherit" }
);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => process.exit(code ?? 1));
