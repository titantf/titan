// Challenge progress hints (titan-challenges): distance counts every half
// second and play time every minute, so the hint and the tick wait at least
// 30 s per player and challenge. A new step (a tenth of the goal) and reaching
// the goal show at once, and every point is still counted. Source pins: there
// is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MAX_GAME_CHALLENGES } from "../../packages/game-contract/src";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-challenges"
);
const read = (file: string) =>
	readFileSync(join(DIR, file), "utf8").replaceAll("\r\n", "\n");
const globals = read("globals.sp");
const progress = read("progress.sp");
const community = read("community.sp");

const CAMPAIGN_MAX = /#define TITAN_CAMPAIGN_MAX (\d+)/u;
const define = (name: string) =>
	new RegExp(`#define ${name} ([\\d.]+)`, "u").exec(globals)?.[1];
const between = (text: string, from: string, to: string) => {
	const start = text.indexOf(from);
	return text.slice(start, text.indexOf(to, start + from.length));
};

test("the game has room for every challenge the API sends (#1626)", () => {
	expect(Number(define("CHALLENGES_MAX"))).toBeGreaterThanOrEqual(
		MAX_GAME_CHALLENGES
	);
});

test("the New Year show looks through that whole list (#1684)", () => {
	const campaign = read("../include/titan/common/campaign.inc");
	const max = CAMPAIGN_MAX.exec(campaign)?.[1];
	expect(max).toBe(define("CHALLENGES_MAX"));
});

test("a contract that ended on a running map says Ended, not a time below zero", () => {
	const line = between(globals, "void Challenges_TimeLine", "\n}\n");
	const left = line.indexOf("else if (slot.expiresAt > now)");
	const ended = line.indexOf("else if (slot.expiresAt > 0)");
	expect(left).toBeGreaterThan(0);
	expect(ended).toBeGreaterThan(left);
	expect(line.slice(left, ended)).toContain('"\\nEnds in %s"');
	expect(line.slice(ended)).toContain('"\\nEnded"');
});

describe("challenge progress hints", () => {
	test("wait 30 s per challenge, with a step every tenth of the goal", () => {
		expect(define("CHALLENGE_HINT_GAP")).toBe("30.0");
		expect(define("CHALLENGE_HINT_STEPS")).toBe("10");
	});

	test("a new step or the goal shows at once", () => {
		const due = between(progress, "bool Progress_HintDue", "\n}\n");
		expect(due).toContain(
			"bool reached = goal > 0 && before < goal && current >= goal;"
		);
		expect(due).toContain(
			"bool step = reached || Progress_Step(before, goal) != Progress_Step(current, goal);"
		);
		expect(due).toContain("if (!step && ");
		expect(due).toContain("now + CHALLENGE_HINT_GAP");
	});

	test("past the goal or with no goal, every point waits for the gap (#727)", () => {
		// A community week keeps counting after its goal: crossing the goal shows
		// once, then there are no more steps (the step stops at the goal) and a
		// goal of 0 has none at all.
		const step = between(progress, "static int Progress_Step", "\n}\n");
		expect(step).toContain("if (goal <= 0)\n\t{\n\t\treturn 0;\n\t}");
		expect(step).toContain("return value >= goal ? CHALLENGE_HINT_STEPS : ");
		const due = between(progress, "bool Progress_HintDue", "\n}\n");
		expect(due).not.toContain("bool step = current >= goal");
	});

	test("each challenge waits on its own, and the counter is added first", () => {
		const onLaw = between(progress, "void Progress_OnLaw", "\n}\n");
		const counted = onLaw.indexOf(
			"TitanAPI_AddCounter(client, slot.key, amount);"
		);
		const due = onLaw.indexOf(
			"if (Progress_HintDue(client, slot.id, current - amount, current, slot.goal))"
		);
		expect(counted).toBeGreaterThan(0);
		expect(due).toBeGreaterThan(counted);
		expect(between(onLaw.slice(due), "{", "}")).toContain("ticked = true;");
	});

	test("the community challenge waits the same way after counting", () => {
		const onLaw = between(community, "bool Community_OnLaw", "\n}\n");
		const counted = onLaw.indexOf(
			"TitanAPI_AddCounter(client, g_sCommunityKey, amount);"
		);
		expect(counted).toBeGreaterThan(0);
		expect(
			onLaw.indexOf('Progress_HintDue(client, "#community"')
		).toBeGreaterThan(counted);
	});

	test("a player who leaves starts fresh", () => {
		expect(between(globals, "void Globals_ResetClient", "\n}\n")).toContain(
			"delete g_hHintNext[client];"
		);
	});
});
