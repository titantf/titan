// pets_tf2 (#48): owners could not see their Seal. The seal model is not in
// TF2's own files (it comes with pd_selbyen), pets.cfg's Downloads was empty
// and plugin-pull never touches configs, so the plugin itself puts the seal
// files in the download table. These pins keep that list, the pets that use
// it and the files FastDL serves (scripts/valve-assets/manifest.json) in step.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadManifest } from "../valve-assets/fetch";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const CUSTOM_LIST = /char g_CustomFiles\[\]\[\] = \{([^}]*)\};/;
const QUOTED = /"([^"]+)"/g;
const MODEL_KEY = /"model"\s+"([^"]+)"/g;
const GAME_DIR = /^game\/tf\//;
const SELBYEN = /props_selbyen\//;

const PLUGIN = [
	read("game/server/plugins/pets_tf2.sp"),
	read("game/server/plugins/pets_tf2/seals.sp"),
].join("\n");
const CUSTOM = (() => {
	const block = PLUGIN.match(CUSTOM_LIST);
	if (!block?.[1]) {
		throw new Error("g_CustomFiles not found in seals.sp");
	}
	return [...block[1].matchAll(QUOTED)].map((m) => m[1] ?? "");
})();

describe("pets.cfg", () => {
	test("comes with setup.sh: a release replaces it only where it is", () => {
		expect(read("game/server/setup.sh")).toContain(
			'tf2_install "$G/tf/addons/sourcemod/configs/pets.cfg" "$SM/configs/"'
		);
	});
});

describe("pets_tf2 custom pet files (#48)", () => {
	test("every seal file FastDL serves is in the plugin's download list", async () => {
		const served = (await loadManifest())
			.map((asset) => asset.path.replace(GAME_DIR, ""))
			.filter((path) => SELBYEN.test(path));
		expect(served.length).toBeGreaterThan(0);
		expect([...CUSTOM].sort()).toEqual([...served].sort());
	});

	test("every pets.cfg model outside TF2's own files is in the download list", () => {
		const models = [
			...read("game/tf/addons/sourcemod/configs/pets.cfg").matchAll(MODEL_KEY),
		].map((m) => m[1] ?? "");
		const custom = models.filter((model) => SELBYEN.test(model));
		expect(custom.length).toBeGreaterThan(0);
		for (const model of custom) {
			expect(CUSTOM).toContain(model);
		}
	});

	test("the files are added while a seal was out here lately (#1690)", () => {
		expect(PLUGIN).toContain('g_SealsOffered = UsedLately("seal", 24);');
		expect(PLUGIN).toContain("if (g_SealsOffered && FileExists(");
		expect(read("game/server/plugins/pets_tf2/pet.sp")).toContain(
			'UsedLately_Mark("seal");'
		);
	});

	test("the files are added, and pets the server has no model for are not offered", () => {
		expect(PLUGIN).toContain("AddFileToDownloadsTable(g_CustomFiles[i]);");
		expect(PLUGIN).toContain("!g_Pet[type].missing");
		expect(read("game/server/plugins/pets_tf2/config.sp")).toContain(
			"!FileExists(g_Pet[i].model, true)"
		);
		expect(read("game/server/plugins/pets_tf2/staff.sp")).toContain(
			"if (g_Pet[i].missing)"
		);
	});
});
