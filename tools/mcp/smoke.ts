#!/usr/bin/env bun
/**
 * Starts each stdio MCP server of tools/mcp (the ones .mcp.json launches)
 * and checks it answers an MCP `initialize` with
 * its server info. `bun tools/mcp/smoke.ts` (CI job "audit", after
 * `bun install --frozen-lockfile --cwd tools/mcp`).
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = import.meta.dir;
const TIMEOUT_MS = 60_000;

export const SERVERS = JSON.parse(
	readFileSync(join(DIR, "package.json"), "utf8")
).scripts as Record<string, string>;

function initialize(name: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn("bun", ["run", "--silent", name], {
			cwd: DIR,
			env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
			stdio: ["pipe", "pipe", "pipe"],
		});
		let out = "";
		let err = "";
		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			reject(
				new Error(`${name}: no initialize response in ${TIMEOUT_MS} ms\n${err}`)
			);
		}, TIMEOUT_MS);
		child.stderr.on("data", (c: Buffer) => {
			err += c.toString();
		});
		child.stdout.on("data", (c: Buffer) => {
			out += c.toString();
			for (const line of out.split("\n")) {
				try {
					const msg = JSON.parse(line) as {
						id?: number;
						result?: { serverInfo?: { name?: string; version?: string } };
					};
					if (msg.id === 1 && msg.result?.serverInfo) {
						clearTimeout(timer);
						child.kill("SIGTERM");
						resolve(
							`${msg.result.serverInfo.name}@${msg.result.serverInfo.version}`
						);
						return;
					}
				} catch {
					// partial line or a log line
				}
			}
		});
		child.on("exit", (code) => {
			clearTimeout(timer);
			reject(new Error(`${name}: exited (${code}) before answering\n${err}`));
		});
		child.stdin.write(
			`${JSON.stringify({
				id: 1,
				jsonrpc: "2.0",
				method: "initialize",
				params: {
					capabilities: {},
					clientInfo: { name: "hype-mcp-smoke", version: "1.0.0" },
					protocolVersion: "2025-06-18",
				},
			})}\n`
		);
	});
}

if (import.meta.main) {
	const results = await Promise.allSettled(
		Object.keys(SERVERS).map(
			async (name) => `${name} → ${await initialize(name)}`
		)
	);
	for (const r of results) {
		if (r.status === "fulfilled") {
			console.log(`mcp smoke: ${r.value}`);
		} else {
			console.error(`mcp smoke: ${(r.reason as Error).message}`);
		}
	}
	process.exit(results.some((r) => r.status === "rejected") ? 1 : 0);
}
