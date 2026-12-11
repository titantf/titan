// Retention policy without a database: the periods and their floor, the stats
// sources the sweep never runs, the off switch, the per-run limits and the
// SteamIDs found in text. The guard: ./retention-guard.test.ts.
import { describe, expect, test } from "bun:test";

import { retentionSweep } from "../../jobs/pkg-retention";
import {
	CHAT_MESSAGE_RETENTION_DAYS,
	CLOSED_TICKET_RETENTION_DAYS,
	DECIDED_APPLICATION_RETENTION_DAYS,
	DEVICE_SESSION_RETENTION_DAYS,
	IDLE_TICKET_CLOSE_DAYS,
	JOIN_HISTORY_RETENTION_DAYS,
	NOTIFICATION_RETENTION_DAYS,
	RetentionFloorError,
	retentionCutoff,
} from "./periods";
import type { RetentionRule } from "./rule";
import { ruleCollection, ruleName } from "./rule";
import { RETENTION_RULES, STATS_SOURCE_RULES } from "./rules";
import { steamIdsIn } from "./steam-mentions";
import { runRetention } from "./sweep";
import {
	parseRetentionMode,
	RETENTION_BATCH_PAUSE_MS,
	RETENTION_BATCH_SIZE,
	RETENTION_MAX_DELETES_PER_RUN,
	retentionLimits,
} from "./switch";

const DAY_MS = 86_400_000;

describe("periods", () => {
	test("each rule has the CEO period, never rounded down", () => {
		const days = (rules: readonly RetentionRule[]) =>
			Object.fromEntries(rules.map((rule) => [ruleName(rule), rule.days]));
		expect(days(RETENTION_RULES)).toEqual({
			device_sessions: 90,
			idle_support_tickets: 366,
			staff_applications: 366,
			support_tickets: 731,
		});
		// Kept for when the stats keep their own totals; not run today.
		expect(days(STATS_SOURCE_RULES)).toEqual({
			chat_messages: 366,
			notifications: 184,
			server_connects: 366,
			server_disconnects: 366,
		});
		expect(IDLE_TICKET_CLOSE_DAYS).toBe(366);
		expect(CHAT_MESSAGE_RETENTION_DAYS).toBe(366);
		expect(JOIN_HISTORY_RETENTION_DAYS).toBe(366);
		expect(DEVICE_SESSION_RETENTION_DAYS).toBe(90);
		expect(NOTIFICATION_RETENTION_DAYS).toBe(184);
		expect(CLOSED_TICKET_RETENTION_DAYS).toBe(731);
		expect(DECIDED_APPLICATION_RETENTION_DAYS).toBe(366);
	});

	test("the default cutoff is exactly the period before now", () => {
		const before = Date.now();
		const cutoff = retentionCutoff("chat_messages", 366).getTime();
		expect(cutoff).toBeGreaterThanOrEqual(before - 366 * DAY_MS);
		expect(cutoff).toBeLessThanOrEqual(Date.now() - 366 * DAY_MS);
	});

	test("an older cutoff is used as asked", () => {
		const older = new Date(Date.now() - 400 * DAY_MS);
		expect(retentionCutoff("chat_messages", 366, older)).toBe(older);
	});

	test("a cutoff younger than the period is refused", () => {
		const younger = new Date(Date.now() - 365 * DAY_MS);
		expect(() => retentionCutoff("chat_messages", 366, younger)).toThrow(
			RetentionFloorError
		);
		expect(() =>
			retentionCutoff("device_sessions", 90, new Date(Date.now()))
		).toThrow(RetentionFloorError);
	});

	test("an invalid cutoff or period is refused", () => {
		expect(() =>
			retentionCutoff("chat_messages", 366, new Date(Number.NaN))
		).toThrow(RetentionFloorError);
		expect(() => retentionCutoff("chat_messages", 0)).toThrow("invalid period");
		expect(() => retentionCutoff("chat_messages", 1.5)).toThrow(
			"invalid period"
		);
	});

	test("a run refuses a younger cutoff before it reads anything", async () => {
		const younger = new Date(Date.now() - 30 * DAY_MS);
		// Not connected: any query would wait for a connection, not throw.
		await expect(
			runRetention({
				cutoffs: { device_sessions: younger },
				mode: "delete",
			})
		).rejects.toThrow(RetentionFloorError);
	});

	test("every rule, staff applications and idle tickets included, refuses a cutoff one day younger than its period", async () => {
		expect(RETENTION_RULES.map(ruleName)).toContain("idle_support_tickets");
		for (const rule of RETENTION_RULES) {
			const name = ruleName(rule);
			const younger = new Date(Date.now() - (rule.days - 1) * DAY_MS);
			// biome-ignore lint/performance/noAwaitInLoops: one rule at a time, each must throw
			await expect(
				runRetention({ cutoffs: { [name]: younger }, mode: "delete" })
			).rejects.toThrow(`for ${name}`);
		}
	});
});

/**
 * The collections the stats and the profile history are built on: server,
 * overview and series stats, map stats, profile analysis and activity read
 * joins and leaves; series and profile extras read chat; the overview reads
 * notifications. Jia Wei, 11 Dec 2026: the sweep keeps them.
 */
const STATS_SOURCES = [
	"chat_messages",
	"notifications",
	"server_connects",
	"server_disconnects",
];

describe("stats sources", () => {
	test("no rule a run applies deletes from a stats source collection", () => {
		for (const rule of RETENTION_RULES) {
			const deletesFrom = [ruleCollection(rule), ...(rule.dependents ?? [])];
			for (const collection of deletesFrom) {
				expect(STATS_SOURCES).not.toContain(collection);
			}
		}
	});

	test("none of the stats source rules is in the run list", () => {
		expect(STATS_SOURCE_RULES.map(ruleCollection).sort()).toEqual(
			STATS_SOURCES
		);
		for (const rule of STATS_SOURCE_RULES) {
			expect(RETENTION_RULES).not.toContain(rule);
		}
	});
});

describe("off switch", () => {
	test("only exactly count or delete switch it on", () => {
		expect(parseRetentionMode("count")).toBe("count");
		expect(parseRetentionMode("delete")).toBe("delete");
		for (const value of [
			undefined,
			null,
			"",
			"off",
			"true",
			"on",
			"DELETE",
			" delete",
			1,
			true,
		]) {
			expect(parseRetentionMode(value)).toBe("off");
		}
	});

	test("off returns without reading the database", async () => {
		// Not connected: a query would hang the test until its timeout.
		expect(await runRetention({ mode: "off" })).toEqual({ mode: "off" });
	});

	test("the job is off by default (RETENTION_MODE unset)", async () => {
		const result = await retentionSweep.run({
			alert: () => Promise.resolve(),
			log: () => undefined,
			name: retentionSweep.name,
			signal: new AbortController().signal,
			startedAt: new Date(),
			trigger: "manual",
		});
		expect(result).toEqual({ mode: "off" });
	});
});

describe("limits", () => {
	test("callers may lower the batch, cap and pause but never raise them", () => {
		expect(retentionLimits()).toEqual({
			batchSize: RETENTION_BATCH_SIZE,
			maxPerRun: RETENTION_MAX_DELETES_PER_RUN,
			pauseMs: RETENTION_BATCH_PAUSE_MS,
		});
		expect(
			retentionLimits({ batchSize: 10, maxPerRun: 25, pauseMs: 0 })
		).toEqual({ batchSize: 10, maxPerRun: 25, pauseMs: 0 });
		expect(
			retentionLimits({
				batchSize: 1e9,
				maxPerRun: 1e9,
				pauseMs: 1e9,
			})
		).toEqual(retentionLimits());
		expect(retentionLimits({ batchSize: 0 }).batchSize).toBe(1);
	});
});

describe("SteamIDs in text", () => {
	test("finds SteamID64, profile links, Steam3 and Steam2", () => {
		const text =
			"cheater https://steamcommunity.com/profiles/76561198000000123 alt [U:1:246] old STEAM_0:1:61 and 76561198000000123 again";
		expect(steamIdsIn(text).sort()).toEqual(
			["76561197960265974", "76561197960265851", "76561198000000123"].sort()
		);
	});

	test("ignores numbers that are not SteamIDs", () => {
		expect(
			steamIdsIn("order 12345678901234567 and 7656119 and [U:1:]")
		).toEqual([]);
	});
});
