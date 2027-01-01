// The merchants in the game (titantf/titan#340) say the lines of merchants.json
// (`bun run game:test`), and the plugin keeps to what the issue asks of them.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { merchantById } from "../../packages/contracts/src/merchants";
import {
	clothesOf,
	MERCHANT_LINES_SP,
	renderMerchantLines,
	SAYS,
} from "./merchant-lines-sp";

const SOURCEMOD = join(import.meta.dir, "..", "..", "game/tf/addons/sourcemod");
const DIR = join(SOURCEMOD, "scripting/titan-merchants");
const read = (path: string) =>
	readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const main = read(join(SOURCEMOD, "scripting/titan-merchants.sp"));
const source = [
	main,
	...readdirSync(DIR)
		.sort()
		.map((file) => read(join(DIR, file))),
].join("\n");

const MODES_RE = /CreateConVar\("titan_merchants_modes", "([^"]+)"/;

test("titan-merchants/lines.sp is up to date", () => {
	expect(read(MERCHANT_LINES_SP)).toBe(renderMerchantLines());
});

test("the plugin says every kind of line it carries", () => {
	const code = source.replace(renderMerchantLines(), "");
	for (const [name] of SAYS) {
		expect(code).toContain(`Say_${name}`);
	}
});

test("they speak only to players who want it", () => {
	expect(source).toContain('TitanAPI_GetSetting(client, "merchantVoices", on)');
	expect(source).toContain("Voice_Say(who, say, near, count)");
});

test("he wears what he wears on the website, not his weapon", () => {
	const handler = merchantById("handler");
	expect(clothesOf(handler)).toHaveLength(handler.look.items.length - 1);
	expect(clothesOf(handler)[0]).toContain("straw_hat");
	const { look } = handler;
	expect(() =>
		clothesOf({ ...handler, look: { ...look, items: [14, 1] } })
	).toThrow("handler wears 1");
});

test("every menu is a command another plugin has", () => {
	expect(source).toContain('"sm_%s", g_sMerchantPage[who]');
	const players = read(
		join(SOURCEMOD, "scripting/titan-players/player_menus.sp")
	);
	const contracts = read(
		join(SOURCEMOD, "scripting/titan-contracts/contracker.sp")
	);
	expect(players).toContain('"sm_supply ');
	expect(players).toContain('"sm_market ');
	expect(contracts).toContain('"sm_contracts"');
});

describe("where they stand", () => {
	const modes = MODES_RE.exec(source)?.[1]?.split(" ") ?? [];

	test("each mode of the default list exists", () => {
		expect(modes[0]).toBe("normal");
		for (const mode of modes.slice(1)) {
			expect(
				existsSync(join(SOURCEMOD, `configs/titan/modes/${mode}.ini`))
			).toBe(true);
		}
	});

	test("not in the modes a prop would disturb", () => {
		for (const mode of [
			"mvm",
			"machine-attacks",
			"slender-fortress",
			"deathrun",
			"jailbreak",
			"dodgeball",
			"combat-surf",
			"jump",
			"minigames",
		]) {
			expect(
				existsSync(join(SOURCEMOD, `configs/titan/modes/${mode}.ini`))
			).toBe(true);
			expect(modes).not.toContain(mode);
		}
	});
});

test("they are props nobody bumps into, on spots of the shared finder", () => {
	expect(source).toContain('CreateEntityByName("prop_dynamic_override")');
	expect(source).toContain('DispatchKeyValue(prop, "solid", "0");');
	expect(source).toContain("TitanSpots_Find(");
	expect(source).toContain("Titan_CanSpawnEntity()");
	expect(source).not.toContain("CreateFakeClient");
});
