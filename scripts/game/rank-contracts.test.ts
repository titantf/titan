// Every objective of the seeded class contracts (S Class to 100 Year Quest)
// can be earned on Titan's own servers: its LAW code is defined in law/codes.inc and
// fired by titan-law outside MvM (titan-law/mvm.sp; MvM moved to renown.tf).
// A contract with a code nobody fires can never be finished, and a player
// only finds out weeks into a 100 Year Quest.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { RANK_CONTRACTS } from "../../apps/server/src/services/game/challenges-contracts/rank-contracts-data";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const DEFINE = /^#define (?<name>LAW_[A-Z0-9_]+) "(?<value>[a-z0-9_]+)"/gmu;
// Any use counts, not just `Law_Fire(..., LAW_X)`: some handlers pick the code
// into a variable first (destroy_building in objective.sp).
const CONSTANT = /\bLAW_[A-Z0-9_]+\b/gu;

/** LAW code -> its `LAW_*` constant, from include/titan/law/codes.inc (law.inc includes it). */
const constants = new Map(
	[
		...readFileSync(
			join(SCRIPTING, "include/titan/law/codes.inc"),
			"utf8"
		).matchAll(DEFINE),
	].map((m) => [m[2], m[1]])
);

/** `LAW_*` constants titan-law uses outside MvM. */
const fired = new Set(
	readdirSync(join(SCRIPTING, "titan-law"))
		.filter((file) => file.endsWith(".sp") && file !== "mvm.sp")
		.flatMap(
			(file) =>
				readFileSync(join(SCRIPTING, "titan-law", file), "utf8").match(
					CONSTANT
				) ?? []
		)
);

test("every seeded rank contract objective is fired on Titan's servers", () => {
	const dead = RANK_CONTRACTS.flatMap((contract) =>
		contract.tasks
			.filter((task) => {
				const constant = constants.get(task.module);
				return !(constant && fired.has(constant));
			})
			.map((task) => `${contract.name}: ${task.module}`)
	);
	expect(dead).toEqual([]);
});

test("the check itself sees MvM and boss codes as not earnable", () => {
	for (const code of ["destroy_tank", "win_wave", "defeat_boss"]) {
		const constant = constants.get(code);
		expect(constant).toBeDefined();
		expect(fired.has(constant ?? "")).toBe(false);
	}
	expect(fired.has("LAW_KILL")).toBe(true);
});
