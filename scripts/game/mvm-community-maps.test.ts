// The community maps of the MvM rotation and their missions (titantf/titan#59,
// #703). Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { GAME, pulled, read, rotation, STOCK_MVM } from "./mvm-rotation";

const POP_EXT = /\.pop$/u;

// titantf/titan#59: the old titan MvM servers' community maps.
describe("community MvM maps", () => {
	const folder = "custom/mvm/population-community";
	// #962: Potato's Memes vs Machines missions count too (tf/custom/potato-memes).
	const files = [
		...readdirSync(join(GAME, folder)),
		...readdirSync(join(GAME, "custom/mvm/potato-memes/scripts/population")),
	];
	// A mission out of play (missions-pulled.txt) needs no map: a map with only such missions leaves the rotation (#708).
	const missions = files.filter(
		(name) =>
			name.startsWith("mvm_") &&
			!pulled.has(name.replace(POP_EXT, "").toLowerCase())
	);
	const community = rotation.filter(
		(map) =>
			map.startsWith("mvm_") &&
			!map.startsWith("mvm_ma_") &&
			!STOCK_MVM.includes(map)
	);

	test("every community map has a mission, every mission a map", () => {
		expect(community.length).toBeGreaterThan(150);
		// Some maps have only missions that the servers keep (#703: copies of TF2's own).
		const archived = new Set(
			read("custom/mvm/missions-archive.txt")
				.split("\n")
				.filter((line) => line && !line.startsWith("//"))
				.map((line) => line.split(" ")[1])
		);
		for (const map of community) {
			expect(
				archived.has(map) || missions.some((name) => name.includes(map))
			).toBe(true);
		}
		// A Memes vs Machines mission can be for a stock map (#962).
		for (const name of missions) {
			expect(
				community.some((map) => name.includes(map)) ||
					STOCK_MVM.some((map) => name.startsWith(`${map}_`))
			).toBe(true);
		}
	});

	test("setup-missions.sh installs them", () => {
		expect(read("server/setup-missions.sh")).toContain(
			'tf2_install "$G"/custom/mvm/population-community/*.pop "$TF/scripts/population/"'
		);
	});
});
