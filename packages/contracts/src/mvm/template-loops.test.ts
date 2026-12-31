import { describe, expect, test } from "bun:test";

import type { Mission } from "./mission";
import { checkMission } from "./mission-checks";
import { missionSafetyChecks } from "./mission-safety";
import { importPop } from "./pop-import";
import { templateLoops } from "./template-loops";

function missionOf(templates: string): Mission {
	const read = importPop(
		`#base robot_giant.pop
		WaveSchedule {
			Templates { ${templates} }
			Wave { WaveSpawn { Where spawnbot TotalCount 1 TFBot { Template T_One } } }
		}`,
		{ map: "mvm_decoy" }
	);
	if (!read.ok) {
		throw new Error(read.error);
	}
	return read.mission;
}

const loopsOf = (templates: string) =>
	templateLoops(missionOf(templates).templates);

describe("templates that start from each other", () => {
	test("one that starts from itself, in any capitals", () => {
		expect(loopsOf("T_One { Template t_one Class Scout }")).toEqual([
			"template T_One starts from itself, so the server would crash",
		]);
	});

	test("two in a ring, and not the one that only leads there", () => {
		expect(
			loopsOf(
				"T_One { Template T_Two } T_Two { Template T_One } T_Three { Template T_One }"
			)
		).toEqual([
			"template T_One starts from T_Two, which starts from it again, so the server would crash",
			"template T_Two starts from T_One, which starts from it again, so the server would crash",
		]);
	});

	test("a chain that ends is fine, also at one of TF2's own", () => {
		expect(
			loopsOf(
				"T_One { Template T_Two } T_Two { Template T_TFBot_Giant_Scout } T_Three { Class Spy }"
			)
		).toEqual([]);
	});

	test("the first template of a name counts, as in the game", () => {
		expect(loopsOf("T_One { Class Scout } T_One { Template T_One }")).toEqual(
			[]
		);
	});

	test("stops the mission before it reaches a server, and in the editor", () => {
		const mission = missionOf("T_One { Template T_One }");
		const message =
			"Mission settings: template T_One starts from itself, so the server would crash";
		expect(missionSafetyChecks(mission).map((check) => check.message)).toEqual([
			message,
		]);
		expect(checkMission(mission)).toMatchObject([{ level: "error", message }]);
	});
});
