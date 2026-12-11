#!/usr/bin/env bun
/**
 * Local live tests of the titan plugins (docs/game/LIVE-TESTS.md): a real TF2
 * dedicated server on this PC, the plugins built and installed like on a game
 * server, a real local hype API with a throw-away test database, suites run
 * over RCON and read back from the server console.
 *
 *   TF2DS_DIR=E:/tf2ds-hype bun run game:live [--suites boot,api,taunts]
 *       [--map cp_badlands] [--port 27400] [--api-port 27405] [--db <url>] [--keep]
 *
 * Exit code 1 when any check fails, a suite does not finish, or SourceMod
 * logged an error. The console and the report are kept in build/game/live.
 */
import type { ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "bun";

import { API_LOG, prepareDatabase, startApi } from "./api";
import type { LiveConfig } from "./config";
import { BUILD, loadConfig } from "./config";
import { compile, install } from "./install";
import type { Rcon } from "./rcon";
import { parseErrorLog } from "./report";
import { fetchRuntime } from "./runtime";
import type { ServerProcess } from "./server";
import {
	consolePath,
	readErrorLogs,
	startServer,
	stopServer,
	waitForRcon,
} from "./server";
import type { SuiteContext } from "./suites";
import { SUITES } from "./suites";

function selectSuites(cfg: LiveConfig) {
	const unknown = cfg.suites.filter((s) => !SUITES.some((x) => x.name === s));
	if (unknown.length > 0) {
		throw new Error(
			`unknown suite ${unknown.join(", ")}; known: ${SUITES.map((s) => s.name).join(", ")}`
		);
	}
	return cfg.suites.length === 0
		? SUITES
		: SUITES.filter((s) => cfg.suites.includes(s.name));
}

function saveArtifacts(cfg: LiveConfig, problems: string[]) {
	mkdirSync(BUILD, { recursive: true });
	if (existsSync(consolePath(cfg))) {
		copyFileSync(consolePath(cfg), join(BUILD, "console.log"));
	}
	writeFileSync(join(BUILD, "sourcemod-errors.log"), readErrorLogs(cfg));
	writeFileSync(
		join(BUILD, "report.json"),
		`${JSON.stringify({ at: new Date().toISOString(), map: cfg.map, problems }, null, 2)}\n`
	);
}

async function main() {
	const cfg = loadConfig(process.argv.slice(2));
	const suites = selectSuites(cfg);
	console.log(
		`live: server ${cfg.serverDir}, port ${cfg.port}, API ${cfg.apiPort}`
	);
	const runtime = await fetchRuntime(cfg.cacheDir);
	const plugins = compile(runtime);
	const registration = prepareDatabase(cfg);
	install(cfg, runtime, plugins, registration.token);

	const problems: string[] = [];
	let api: ChildProcess | null = null;
	let srcds: ServerProcess | null = null;
	let rcon: Rcon | null = null;
	try {
		api = await startApi(cfg);
		console.log(`live: API up (log ${API_LOG}); starting srcds on ${cfg.map}`);
		srcds = startServer(cfg);
		rcon = await waitForRcon(cfg, srcds);
		// Plugins that wait a frame or two after the map start.
		await sleep(5000);
		const ctx: SuiteContext = {
			cfg,
			problems,
			rcon,
			serverId: registration.serverId,
		};
		for (const suite of suites) {
			console.log(`\n# ${suite.name}: ${suite.about}`);
			try {
				await suite.run(ctx);
			} catch (error) {
				problems.push(`${suite.name}: ${String(error)}`);
			}
		}
		const errors = parseErrorLog(readErrorLogs(cfg));
		console.log(`\n# sourcemod error log: ${errors.length} entries`);
		for (const e of errors) {
			console.log(`  ${e.split("\n")[0]}`);
			problems.push(`SourceMod error: ${e}`);
		}
	} catch (error) {
		problems.push(`harness: ${String(error)}`);
	} finally {
		saveArtifacts(cfg, problems);
		if (cfg.keep) {
			rcon?.close();
		} else {
			if (srcds) {
				await stopServer(srcds, rcon);
			}
			api?.kill();
		}
	}
	if (problems.length > 0) {
		console.log(`\nlive: FAILED, ${problems.length} problem(s):`);
		for (const p of problems) {
			console.log(`  - ${p.split("\n")[0]}`);
		}
		console.log(`console: ${join(BUILD, "console.log")}`);
	} else {
		console.log(`\nlive: all ${suites.length} suite(s) passed`);
	}
	if (cfg.keep) {
		// The API is a child of this process: stay alive until Ctrl+C.
		console.log(
			`live: --keep: server on 127.0.0.1:${cfg.port} (rcon password ${cfg.rconPassword}), ` +
				`API on 127.0.0.1:${cfg.apiPort}. Ctrl+C stops the API.`
		);
		await new Promise(() => undefined);
	}
	process.exit(problems.length > 0 ? 1 : 0);
}

await main();
