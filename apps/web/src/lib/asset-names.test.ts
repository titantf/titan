import { describe, expect, test } from "bun:test";
import { STOCK_MODEL_DIR } from "@/components/servers/lobby/lobby-look";
import served from "../../../../tools/tf-assets/served-manifest.json";

import { namedAssets } from "./asset-names";

const files = new Set(served.files);
/** A stock class model file: models__player__<class>.glb. */
const LOBBY_MODEL = /^models__player__[a-z]+\.glb$/u;

describe("asset names", () => {
	const named = namedAssets();

	test("every file the code names is in the asset tool's served manifest", () => {
		expect(named.files.filter((file) => !files.has(file))).toEqual([]);
	});

	test("every map the Climb stands in is in the maps index", () => {
		expect(named.maps.filter((map) => !served.maps.includes(map))).toEqual([]);
	});

	test("the lobby's nine stock class models are served; it needs no manifest file", () => {
		const lobby = named.files.filter(
			(file) =>
				file.startsWith(STOCK_MODEL_DIR) &&
				LOBBY_MODEL.test(file.slice(STOCK_MODEL_DIR.length))
		);
		expect(lobby).toHaveLength(9);
		expect(lobby.filter((file) => !files.has(file))).toEqual([]);
		expect(named.files).not.toContain(`${STOCK_MODEL_DIR}manifest.json`);
	});

	test("the list covers each part of the site that names files", () => {
		for (const expected of [
			"/assets/tf/classes/scout.glb",
			"/assets/tf/anims/spy.json",
			"/assets/tf/maps/index.json",
			"/assets/tf/skins/blu.json",
			"/assets/tf/models/props_2fort/miningcrate001.glb",
			"/assets/tf2/spike/models__player__demo.glb",
			"/assets/tf2/poses/models__player__soldier.glb",
		]) {
			expect(named.files).toContain(expected);
		}
	});
});
