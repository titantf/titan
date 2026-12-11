/**
 * The live test suites, in run order. A suite drives the server over RCON
 * and reads the result from the console; the checks themselves run inside
 * the plugins (game/tests/titan-livetest.sp and the `TITAN_LIVETEST` suites
 * in the titan plugins). Add a suite here and its SourcePawn side together.
 */
import { sleep } from "bun";

import { inspectDatabase } from "./api";
import type { LiveConfig } from "./config";
import type { Rcon } from "./rcon";
import { failedExtensions, parseTestLines, suiteProblems } from "./report";
import { readConsole, waitForConsole } from "./server";

export interface SuiteContext {
	cfg: LiveConfig;
	/** Every failure of the run, one line each. */
	problems: string[];
	rcon: Rcon;
	serverId: string;
}

export interface Suite {
	about: string;
	name: string;
	run: (ctx: SuiteContext) => Promise<void>;
}

/** A harness-side check, printed like the plugins' ones. */
function check(
	ctx: SuiteContext,
	suite: string,
	ok: boolean,
	name: string,
	detail = ""
) {
	console.log(
		`  ${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` (${detail})`}`
	);
	if (!ok) {
		ctx.problems.push(`${suite}: ${name}${detail ? ` (${detail})` : ""}`);
	}
}

/**
 * Runs one plugin suite command and waits for its DONE line. What a command
 * prints while it runs goes back over RCON (the server redirects it); what
 * its timers print later goes to the console. Both are read.
 */
async function pluginSuite(
	ctx: SuiteContext,
	suite: string,
	command: string,
	timeoutMs: number
) {
	const from = readConsole(ctx.cfg).length;
	const reply = await ctx.rcon.exec(command);
	const doneLine = new RegExp(`\\[TITAN TEST\\] DONE ${suite} `, "u");
	if (!doneLine.test(reply)) {
		await waitForConsole(ctx.cfg, doneLine, from, timeoutMs);
	}
	const text = `${reply}\n${readConsole(ctx.cfg).slice(from)}`;
	const result = parseTestLines(text).get(suite);
	for (const line of result?.passed ?? []) {
		console.log(`  PASS ${line}`);
	}
	for (const f of result?.failed ?? []) {
		console.log(`  FAIL ${f.check}${f.detail ? ` (${f.detail})` : ""}`);
	}
	ctx.problems.push(...suiteProblems(result, suite));
}

const NEWLINE = /\r?\n/u;
const BOT_LINE = /\bBOT\b/u;
const OUTBOX = /outbox=(?<outbox>\d+)/u;
const DEAD_LETTERS = /dead_letters=(?<deadLetters>\d+)/u;

const CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavyweapons",
	"engineer",
	"medic",
	"sniper",
	"spy",
];

/** Bots on the server: the `status` lines marked BOT. */
async function botCount(rcon: Rcon): Promise<number> {
	const status = await rcon.exec("status");
	return status.split(NEWLINE).filter((l) => BOT_LINE.test(l)).length;
}

/**
 * Flushes the titan-api outbox and reads `sm_titanapi_status` until the
 * outbox is empty or the time is up; returns the last reading.
 */
async function waitForDrain(rcon: Rcon, timeoutMs: number) {
	const end = Date.now() + timeoutMs;
	for (;;) {
		await rcon.exec("sm_titanapi_flush");
		await sleep(2000);
		const status = await rcon.exec("sm_titanapi_status");
		const outbox = OUTBOX.exec(status)?.[1];
		const dead = DEAD_LETTERS.exec(status)?.[1];
		if (outbox === "0" || Date.now() >= end) {
			return { dead, outbox };
		}
	}
}

export const SUITES: Suite[] = [
	{
		about: "every titan plugin and runtime extension loads and runs",
		name: "boot",
		async run(ctx) {
			const exts = await ctx.rcon.exec("sm exts list");
			const failed = failedExtensions(exts);
			check(
				ctx,
				"boot",
				failed.length === 0,
				"no extension failed to load",
				failed.join("; ")
			);
			await pluginSuite(ctx, "boot", "sm_titantest_boot", 30_000);
		},
	},
	{
		about:
			"titan-api talks to the local API: online, clock, the server's events applied, outbox empty",
		name: "api",
		async run(ctx) {
			await pluginSuite(ctx, "api", "sm_titantest_api", 150_000);
			// titan-server emits server.heartbeat on its own; it must reach the database.
			await ctx.rcon.exec("sm_titanapi_flush");
			const end = Date.now() + 120_000;
			let db = inspectDatabase(ctx.cfg, ctx.serverId);
			const applied = () =>
				db.events
					.filter(
						(e) => e.type === "server.heartbeat" && e.status === "applied"
					)
					.reduce((sum, e) => sum + e.n, 0);
			while (applied() === 0 && Date.now() < end) {
				await sleep(5000);
				db = inspectDatabase(ctx.cfg, ctx.serverId);
			}
			check(
				ctx,
				"api",
				applied() > 0,
				"server.heartbeat events reach the database",
				`${applied()} applied`
			);
			const ping = db.heartbeats.latest;
			check(
				ctx,
				"api",
				ping?.map === ctx.cfg.map,
				"a heartbeat ping with the current map is stored",
				`${db.heartbeats.count} ping(s), latest map ${ping?.map ?? "none"}`
			);
			check(
				ctx,
				"api",
				Boolean(ping?.smVersion && ping.pluginVersion),
				"the heartbeat ping carries the SourceMod and plugin versions",
				`sm "${ping?.smVersion ?? ""}", plugin "${ping?.pluginVersion ?? ""}"`
			);
			// titan-server keeps queueing heartbeats, so the outbox is empty
			// between sends, not at every moment: wait for one empty reading.
			const { dead, outbox } = await waitForDrain(ctx.rcon, 30_000);
			check(
				ctx,
				"api",
				outbox === "0",
				"the outbox drained",
				`outbox=${outbox}`
			);
			check(
				ctx,
				"api",
				dead === "0",
				"no dead letters",
				`dead_letters=${dead}`
			);
			const bad = db.events.filter((e) => e.status !== "applied");
			check(
				ctx,
				"api",
				bad.length === 0,
				"no event was rejected or expired",
				bad.map((e) => `${e.type} ${e.status} x${e.n}`).join(", ")
			);
		},
	},
	{
		about: "every !taunt menu entry plays on a bot of each class",
		name: "taunts",
		async run(ctx) {
			await ctx.rcon.exec("tf_bot_kick all");
			for (const cls of CLASSES) {
				// noquota: without it TF2's bot quota manager kicks the bots
				// again within a second (tf_bot_quota and join-after-player rules).
				await ctx.rcon.exec(`tf_bot_add 1 ${cls} red easy noquota`);
			}
			const end = Date.now() + 60_000;
			while ((await botCount(ctx.rcon)) < CLASSES.length && Date.now() < end) {
				await sleep(1000);
			}
			// Let the bots spawn and land.
			await sleep(8000);
			await pluginSuite(ctx, "taunts", "sm_titantest_taunts", 180_000);
			await ctx.rcon.exec("tf_bot_kick all");
		},
	},
];
