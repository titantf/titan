// The part of setup.sh that installs the mission files; mission-pull.sh runs it too
// (titantf/titan#5310). Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { GAME, read } from "./mvm-rotation";

describe("setup-missions.sh", () => {
	const missions = read("server/setup-missions.sh");

	test("setup.sh runs it", () => {
		expect(read("server/setup.sh")).toContain(
			'\n. "$G/server/setup-missions.sh"'
		);
	});

	test("setup-missions.sh installs the popfiles where titan-mvm reads them", () => {
		expect(missions).toContain(
			'tf2_install "$G"/custom/mvm/population/*.pop "$TF/scripts/population/"'
		);
		expect(
			read("tf/addons/sourcemod/scripting/titan-mvm/mission.sp")
		).toContain('#define POPULATION_PATH "scripts/population/"');
	});

	test("setup-missions.sh installs the upgrade stations and soundscapes hamn's maps need (#643)", () => {
		expect(missions).toContain(
			'tf2_install "$G"/custom/mvm/scripts/ma_pu/*.txt "$TF/scripts/ma_pu/"'
		);
		expect(missions).toContain(
			'tf2_install "$G"/custom/mvm/scripts/soundscapes_*.txt "$TF/scripts/"'
		);
		expect(readdirSync(join(GAME, "custom/mvm/scripts/ma_pu"))).toHaveLength(
			13
		);
	});
});
