// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the rule it pins
// A finished challenge or contract says so at the goal, and its rewards come
// with the server's answer (#1516). Source pins: there is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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
const rewards = read("titan-challenges/rewards.sp");
const contract = read("titan-contracts/progress.sp");
const turnIn = read("titan-contracts/actions_turnin.sp");
const notices = read("titan-api/notices.sp");

describe("at the goal, before the server has answered", () => {
	test("a challenge plays its sound and says that the rewards are on the way", () => {
		const law = fn(progress, "Progress_OnLaw");
		expect(law).toMatch(
			/slot\.completing = true;\s*TitanAPI_FlushCounters\(client, true\);\s*Titan_GoalReached\(client, slot\.id, slot\.name, SND_CHALLENGE_COMPLETE,/u
		);
		expect(law).toContain("Your rewards are on the way.");
	});

	test("a contract does the same with the sound of its level", () => {
		expect(fn(contract, "Progress_OnLaw")).toMatch(
			/Titan_GoalReached\([\s\S]*?Contracts_PlayComplete\(client, g_Contract\[client\]\.level\);/u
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
			/TitanAPI_GetPendingCounter\(client, slot\.key\) != 0\)\s*\{\s*continue;/u
		);
		expect(fn(contract, "Progress_CheckGoal")).toContain(
			"!Progress_Pending(client)"
		);
	});

	test("a player who left reads it on the next join", () => {
		const text = fn(notices, "Notices_LateText");
		for (const kind of [
			"challenges.completed",
			"contracts.completed",
			"teamcontracts.rewarded",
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
