// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the rule it pins
// A finished challenge or contract says so at the goal, and its rewards come
// with the server's answer (#1516). Source pins: there is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

/** A top-level function, from its name to the closing brace in column 0. */
function fn(source: string, name: string): string {
	const m = new RegExp(
		`^[a-zA-Z ]*\\b${name}\\([^;]*?\\)\\n\\{[\\s\\S]*?^\\}`,
		"mu"
	).exec(source);
	if (!m) {
		throw new Error(`function ${name} not found`);
	}
	return m[0];
}

const goal = read("include/titan/common/complete.inc");
const progress = read("titan-challenges/progress.sp");
const objectives = read("titan-challenges/objectives.sp");
const rewards = read("titan-challenges/rewards.sp");
const contract = read("titan-contracts/progress.sp");
const turnIn = read("titan-contracts/actions_turnin.sp");
const notices = read("titan-api/notices.sp");

describe("at the goal, before the server has answered", () => {
	test("a challenge plays its sound and says that the rewards are on the way", () => {
		// Both kinds of contract, with one goal and with objectives, end here.
		expect(
			fn(progress, "Progress_OnLaw").split("Progress_Reached(client, slot,")
		).toHaveLength(3);
		const reached = fn(progress, "Progress_Reached");
		expect(reached).toMatch(
			/slot\.completing = true;\s*TitanAPI_FlushCounters\(client, true\);\s*Titan_GoalReached\(client, slot\.id, slot\.name, SND_CHALLENGE_COMPLETE,/u
		);
		expect(reached).toContain("Your rewards are on the way.");
	});

	test("a contract does the same with the sound of its level", () => {
		expect(fn(contract, "Progress_TellReached")).toMatch(
			/Titan_GoalReached\([\s\S]*?Contracts_PlayComplete\(client, g_Contract\[client\]\[n\]\.level\);/u
		);
	});

	test("one goal is told once, and a slow server is said in plain words", () => {
		expect(fn(goal, "Titan_GoalReached")).toContain(
			"SetValue(key, now, false)"
		);
		expect(fn(goal, "Timer_TitanGoalSlow")).toContain("The server is slow.");
	});
});

describe("when the server has answered", () => {
	test("the sound does not play a second time", () => {
		expect(
			fn(read("titan-challenges/notices.sp"), "Notices_OnChallengeCompleted")
		).toMatch(
			/if \(!Titan_GoalConfirmed\(client, id\)\)\s*\{\s*EmitSoundToClient/u
		);
		expect(
			fn(read("titan-contracts/actions.sp"), "Actions_OnCompleted")
		).toMatch(
			/if \(!Titan_GoalConfirmed\(client, runId\)\)\s*\{\s*Contracts_PlayComplete/u
		);
	});

	test("the rewards of one challenge show at once; several share a line", () => {
		expect(rewards).toMatch(/#define REWARDS_SOON 0\.1\b/u);
		expect(fn(rewards, "Rewards_Add")).toMatch(
			/Titan_GoalsWaiting\(client\) == 0;[\s\S]*last \? REWARDS_SOON : REWARDS_WAIT/u
		);
	});

	test("a contract that was turned in pays without a pause", () => {
		expect(turnIn).not.toContain("CreateTimer(");
		expect(fn(turnIn, "Actions_OnTurnInResult")).toContain(
			"Objective_PrintRewardAll("
		);
	});

	test("a goal is refused only when none of its points is on the way", () => {
		expect(fn(progress, "Progress_CheckGoals")).toMatch(
			/Objectives_Pending\(client, slot\) != 0\)\s*\{\s*continue;/u
		);
		expect(fn(objectives, "Objectives_Pending")).toContain(
			"pending += TitanAPI_GetPendingCounter(client, o.key);"
		);
		expect(fn(contract, "Progress_CheckGoal")).toContain(
			"!Progress_Pending(client, n)"
		);
	});

	test("points the server holds are neither refused nor dropped (#1945)", () => {
		// titan-api keeps them pending until the server says how they ended.
		expect(fn(read("titan-api/results.sp"), "Results_Dispatch")).toMatch(
			/"counters\.delta"\) && !\(status == TitanEvent_Rejected && StrEqual\(code, "BUDGET_HELD"\)\)\)\s*\{[\s\S]*?Counters_SettleInFlight\(/u
		);
		expect(fn(notices, "Notices_Dispatch")).toMatch(
			/"counters\.settled"\)\)\s*\{\s*Notices_CountersSettled\(eventId, steamid, data\);\s*delete data;\s*continue;/u
		);
		expect(fn(notices, "Notices_CountersSettled")).toContain(
			'Results_Dispatch(eventId, "counters.delta", steamid,'
		);
		expect(goal).toContain('#define TITAN_GOAL_HELD_CODE "BUDGET_HELD"');
		expect(fn(goal, "Titan_GoalHeld")).toContain("it finishes by itself");
		expect(fn(goal, "Timer_TitanGoalSlow")).toContain(
			"since != TITAN_GOAL_HELD"
		);
	});

	test("every kind of contract waits for held points instead of refusing them (#1945)", () => {
		const held = /TITAN_GOAL_HELD_CODE\)\)\s*\{([\s\S]*?)return;/u;
		const branch = (path: string, name: string) =>
			held.exec(fn(read(path), name))?.[1] ?? "";
		const campaign = branch("titan-challenges.sp", "TitanAPI_OnEventResult");
		expect(campaign).toContain("Progress_HoldGoals(client);");
		expect(campaign).toContain("Cards_HoldGoals(client);");
		expect(branch("titan-contracts.sp", "TitanAPI_OnEventResult")).toContain(
			"Progress_HoldGoals(client);"
		);
		const team = branch("titan-missions/notices.sp", "Notices_OnResult");
		expect(team).toContain('Titan_GoalHeld(client, g_sWonKey, "");');
		expect(team).not.toContain("Notices_Forget(");
		for (const source of [
			fn(progress, "Progress_HoldGoals"),
			fn(read("titan-challenges/cards.sp"), "Cards_HoldGoals"),
			fn(contract, "Progress_HoldGoals"),
		]) {
			expect(source).toContain("Titan_GoalHeld(client, ");
			expect(source).toMatch(/Pending(Counter)?\(client/u);
		}
	});

	test("held points still count after a map change (#1945)", () => {
		const held = read("titan-api/held.sp");
		const apply = fn(
			read("titan-api/snapshot_cache.sp"),
			"Players_ApplySnapshot"
		);
		// Before the forwards, so the plugins load with the points in place.
		expect(apply).toMatch(
			/if \(full\)\s*\{\s*Held_Apply\(client, data\);\s*\}[\s\S]*Players_FireLoaded\([\s\S]*Held_Tell\(client\);/u
		);
		// An answer without the list says nothing about them.
		expect(fn(held, "Held_Apply")).toMatch(
			/!data\.HasKey\("held"\)[^{]*\{\s*return;/u
		);
		// A batch counts once: not next to its own flight, not after its end.
		expect(fn(held, "Held_Restore")).toMatch(
			/BySeq\[client\]\.GetValue\(flight, points\)\)\s*\{\s*return false;/u
		);
		expect(fn(held, "Held_Apply")).toContain("s_Settled.GetValue(eventId");
		expect(fn(notices, "Notices_CountersSettled")).toContain(
			"Held_Settled(eventId);"
		);
		// The goal is not announced a second time.
		for (const source of [
			fn(progress, "Progress_HoldGoals"),
			fn(read("titan-challenges/cards.sp"), "Cards_HoldGoals"),
			fn(contract, "Progress_HoldGoals"),
		]) {
			expect(source).toContain("reached || Titan_GoalWaiting(client, ");
			expect(source).toMatch(/completing = [\s\S]*Titan_GoalHeld\(/u);
		}
	});

	test("the line about too few points is only said by the plugins above", () => {
		const said = readdirSync(DIR, { encoding: "utf8", recursive: true })
			.filter((path) => path.endsWith(".sp") || path.endsWith(".inc"))
			.filter((path) => read(path).includes("The server counted fewer points"))
			.map((path) => path.replaceAll("\\", "/"))
			.sort();
		expect(said).toEqual([
			"titan-challenges/cards.sp",
			"titan-challenges/progress.sp",
			"titan-contracts/progress.sp",
		]);
	});

	test("a player who left reads it on the next join", () => {
		const text = fn(notices, "Notices_LateText");
		for (const kind of [
			"challenges.completed",
			"contracts.completed",
			"teamcontracts.rewarded",
			"economy.levelReward",
			"players.weeklyReward",
			"battlepass.levelUp",
			"farm.seedFound",
		]) {
			expect(text).toContain(`"${kind}"`);
		}
		expect(fn(notices, "Notices_Dispatch")).toContain('"late:%s:%d.%s"');
	});
});

test("the points that finish a goal go first and are never given up", () => {
	expect(fn(read("titan-api/counters.sp"), "Counters_Flush")).toContain(
		"s_CounterPayload, 1, now, urgent, 0);"
	);
	expect(fn(read("titan-api/outbox.sp"), "Outbox_Insert")).toContain(
		"immediate && deadlineSeconds > 0 ? occurredAt + deadlineSeconds : 0"
	);
});
