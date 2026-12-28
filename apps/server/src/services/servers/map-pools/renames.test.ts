// Renamed missions (titantf/titan#1151): a stored old popfile name means the
// mission under its name now.
import { describe, expect, test } from "bun:test";

import { POOL_MISSIONS, withKnownMissions } from "./catalog";
import table from "./mission-renames.json";
import {
	mapRuleNow,
	missionNamesBefore,
	missionNow,
	missionSavedAs,
	missionsNow,
} from "./renames";

describe("renamed missions", () => {
	test("an old name, in any case, is the name now; other names stay", () => {
		expect(missionNow("mvm_alps_solo_one_mann_army")).toBe(
			"mvm_alps_int_solo_one_mann_army"
		);
		expect(missionNow("MVM_Alps_Solo_One_Mann_Army")).toBe(
			"mvm_alps_int_solo_one_mann_army"
		);
		expect(missionNow("mvm_alps_int_siege_of_the_week")).toBe(
			"mvm_alps_int_siege_of_the_week"
		);
		expect(missionNow("mvm_bigrock_advanced1")).toBe("mvm_bigrock_advanced1");
	});

	test("a default mission <map>.pop has a difficulty now", () => {
		expect(missionNow("mvm_airdrop_rc3")).toBe("mvm_airdrop_rc3_int_default");
	});

	test("a law rule: an old mission is renamed, a map stays the map", () => {
		expect(mapRuleNow("mvm_alps_solo_one_mann_army")).toBe(
			"mvm_alps_int_solo_one_mann_army"
		);
		expect(mapRuleNow("mvm_airdrop_rc3")).toBe("mvm_airdrop_rc3");
		expect(mapRuleNow("cp_dustbowl")).toBe("cp_dustbowl");
	});

	test("the old names of a mission, for stats saved under them", () => {
		expect(missionNamesBefore("mvm_alps_int_solo_one_mann_army")).toEqual([
			"mvm_alps_solo_one_mann_army",
		]);
		expect(missionNamesBefore("mvm_alps_int_siege_of_the_week")).toEqual([]);
	});

	test("every name the rows of a mission can have, from any of them", () => {
		const map = "mvm_alps";
		const names = [
			"mvm_alps_int_solo_one_mann_army",
			"mvm_alps_solo_one_mann_army",
		];
		for (const popfile of names) {
			expect(missionSavedAs({ map, popfile }).sort()).toEqual(names);
		}
		const other = "mvm_alps_int_siege_of_the_week";
		expect(missionSavedAs({ map, popfile: other })).toEqual([other]);
	});

	test("a map's own mission is also saved without a name", () => {
		const map = "mvm_airdrop_rc3";
		const names = ["", map, `${map}_int_default`];
		for (const popfile of names) {
			expect(missionSavedAs({ map, popfile }).sort()).toEqual(names);
		}
	});

	test("stored names as they are now, each once", () => {
		expect(
			missionsNow([
				"mvm_alps_solo_one_mann_army",
				"mvm_alps_int_solo_one_mann_army",
				"mvm_alps_int_siege_of_the_week",
			])
		).toEqual([
			"mvm_alps_int_solo_one_mann_army",
			"mvm_alps_int_siege_of_the_week",
		]);
	});

	test("a pool keeps a mission switched off under its old name", () => {
		const [alps] = withKnownMissions([
			{
				group: "",
				map: "mvm_alps",
				offMissions: ["mvm_alps_solo_one_mann_army"],
			},
		]);
		expect(alps?.offMissions).toEqual(["mvm_alps_int_solo_one_mann_army"]);
	});

	test("no old name is still a mission of the list", () => {
		const names = new Set(
			Object.values(POOL_MISSIONS).flatMap((list) =>
				list.map((m) => m.name.toLowerCase())
			)
		);
		for (const row of Object.values(table)) {
			for (const cell of row.split("; ")) {
				const from = cell.split(">")[0] ?? "";
				expect({ from, listed: names.has(from.toLowerCase()) }).toEqual({
					from,
					listed: false,
				});
			}
		}
	});
});
