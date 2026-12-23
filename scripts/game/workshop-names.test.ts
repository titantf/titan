// Workshop map names for the site (titantf/titan#763): read from the Hub's
// UMC map cycle, and the committed list is up to date.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { workshopIds } from "./fastdl-workshop";
import {
	readWorkshopNames,
	renderWorkshopNames,
	WORKSHOP_CYCLE_PATH,
	WORKSHOP_NAMES_PATH,
} from "./workshop-names";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

describe("Workshop map names", () => {
	test("the display name without its group; an entry in use wins", () => {
		const names = readWorkshopNames(
			[
				'	"workshop_11" { "display" "gg_Hydro_v18 (Gun Game VScript)" }',
				'	//     "workshop_12" { "display" "pl_polar" }',
				'	//  "workshop_11" { "display" "gg_hydro_v17" }',
				'	"workshop_13" { "display" "not a map name" }',
				'	"cp_dustbowl" {}',
			].join("\n")
		);
		expect(Object.fromEntries(names)).toEqual({
			"11": "gg_hydro_v18",
			"12": "pl_polar",
		});
	});

	test("every Workshop map in use has a name", () => {
		const cycle = read(WORKSHOP_CYCLE_PATH);
		const names = readWorkshopNames(cycle);
		expect(workshopIds(cycle).filter((id) => !names.has(id))).toEqual([]);
	});

	test("the committed list is what `bun run game:missions` writes", () => {
		expect(read(WORKSHOP_NAMES_PATH)).toBe(
			renderWorkshopNames(readWorkshopNames(read(WORKSHOP_CYCLE_PATH)))
		);
	});
});
