// Mini hats (#1998) in the game: the hats of the plugins are those of the shop,
// they stack the same way, they have a place on every pet, and they are looks
// only that go before a pet or a building ever has to. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	BUILDING_HAT_SLOT_IDS,
	MINI_HAT_ITEM_TYPE,
	MINI_HAT_LIMIT,
	MINI_HAT_SINK,
	MINI_HATS,
	PET_HAT_SLOT_IDS,
} from "../../packages/contracts/src/mini-hats";
import {
	LOADOUT_SLOTS,
	loadoutSlotKeyOf,
} from "../../packages/game-contract/src/domains/items-slots";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");
const include = (name: string) =>
	read(`game/tf/addons/sourcemod/scripting/include/titan/${name}`);

const ROW = /^\t\{ "([^"]+)", "([^"]+)", ([^}]+) \},$/gm;
const DEFINE = /^#define (\w+)\s+([\d.]+)/gm;
/** `"hat"` and `"hat_on"` of a pet: numbers, after an attachment for the second. */
const PET_BLOCK = /^\t"(\d+)"\n\t\{\n([\s\S]*?)\n\t\}/gm;
const HAT = /^\t\t"hat"\s+"([^"]*)"$/m;
const HAT_ON = /^\t\t"hat_on"\s+"(\S+) ([^"]*)"$/m;
const HAT_BONE = /^\t\t"hat_bone"\s+"((?:-?[\d.]+ ){6})(\S[^"]*)"$/m;
/** What a plugin would touch to change more than looks. */
const CHANGES_BUILDING =
	/m_iHealth|m_iMaxHealth|SDKHook_OnTakeDamage|m_vecMaxs/;

const rows = include("minihats.inc");
const worn = include("minihats-worn.inc");
const pets = read("game/server/plugins/pets_tf2/hats.sp");
const sets = read("game/server/plugins/buildinghats/sets.sp");
const sight = read("game/server/plugins/buildinghats/sight.sp");

const defines = (source: string) =>
	new Map([...source.matchAll(DEFINE)].map(([, k, v]) => [k, Number(v)]));

/** One function of a plugin file, from its signature to its closing brace. */
const body = (source: string, signature: string): string => {
	const start = source.indexOf(signature);
	expect([signature, start > -1]).toEqual([signature, true]);
	return source.slice(start, source.indexOf("\n}\n", start));
};
const numbersOf = (text: string | undefined, split: string) =>
	(text ?? "").split(split).map(Number);

describe("the hats in the plugins", () => {
	test("are those of the shop, with the same sizes", () => {
		expect(
			[...rows.matchAll(ROW)].map(([, slug, model, numbers]) => {
				const [x, y, base, height, fit] = numbersOf(numbers, ", ");
				return { base, fit, height, model, slug, x, y };
			})
		).toEqual(
			MINI_HATS.map(({ base, fit, height, model, slug, x, y }) => ({
				base,
				fit,
				height,
				model,
				slug,
				x,
				y,
			}))
		);
	});

	test("fit the plugins' buffers", () => {
		expect(rows).toContain("char slug[24];");
		expect(rows).toContain("char model[80];");
		for (const { model, slug } of MINI_HATS) {
			expect(slug.length).toBeLessThan(24);
			expect(model.length).toBeLessThan(80);
		}
	});

	test("stack as on the site", () => {
		const values = defines(rows);
		expect(values.get("MINIHAT_LIMIT")).toBe(MINI_HAT_LIMIT);
		expect(values.get("MINIHAT_SINK")).toBe(MINI_HAT_SINK);
		const place = body(rows, "stock void MiniHat_Place(");
		for (const line of [
			"scale = width * s_MiniHats[row].fit;",
			"origin[2] = top - (MINIHAT_SINK * s_MiniHats[row].height + s_MiniHats[row].base) * scale;",
			"top += s_MiniHats[row].height * scale * (1.0 - 2.0 * MINIHAT_SINK);",
		]) {
			expect(place).toContain(line);
		}
	});

	test("are as big as the stand asks, also those of one bone (#6858)", () => {
		const one = [...rows.matchAll(ROW)].filter(([, , , numbers]) =>
			numbers?.split(", ")[5]?.startsWith("true")
		);
		expect(one.length).toBe(18);
		expect(body(rows, "stock float MiniHat_Scale(")).toContain(
			"s_MiniHats[row].one ? OneBone_Scale(size) : size"
		);
		expect(body(worn, "stock int MiniHat_Make(")).toContain(
			'"m_flModelScale", MiniHat_Scale(row, scale)'
		);
		// The place of the hat and of its effect are off by the same.
		expect(body(rows, "stock void MiniHat_Place(")).toContain(
			"MiniHat_Shift(row, scale, origin, 1.0);"
		);
		expect(body(rows, "stock void MiniHat_Middle(")).toContain(
			"MiniHat_Shift(row, scale, middle, -1.0);"
		);
	});

	test("come from three loadout slots each", () => {
		for (const [ids, key, source] of [
			[PET_HAT_SLOT_IDS, "pethat", pets],
			[BUILDING_HAT_SLOT_IDS, "buildinghat", sets],
		] as const) {
			expect(ids.map(loadoutSlotKeyOf)).toEqual([1, 2, 3].map((n) => key + n));
			for (const id of ids) {
				expect(LOADOUT_SLOTS[loadoutSlotKeyOf(id) ?? ""]?.category).toBe(
					MINI_HAT_ITEM_TYPE
				);
			}
			expect(source).toContain(`MiniHat_Read(client, "${key}", n + 1,`);
		}
	});

	test("are looks only", () => {
		const make = body(worn, "stock int MiniHat_Make(");
		expect(make).toContain('DispatchKeyValue(hat, "solid", "0");');
		expect(make).toContain("Titan_EntSlot(hat)");
	});
});

describe("hats on a pet", () => {
	const blocks = [
		...read("game/tf/addons/sourcemod/configs/pets.cfg").matchAll(PET_BLOCK),
	];

	test("have a place on every pet", () => {
		expect(blocks.length).toBeGreaterThan(150);
		for (const [, id, block] of blocks) {
			const hat = numbersOf(HAT.exec(block ?? "")?.[1], " ");
			expect([id, hat.length, hat.every(Number.isFinite)]).toEqual([
				id,
				5,
				true,
			]);
			expect([id, (hat[3] ?? 0) > 0]).toEqual([id, true]);
			if (block?.includes('"hat_on"')) {
				const on = numbersOf(HAT_ON.exec(block)?.[2], " ");
				expect([id, on.length, on.every(Number.isFinite)]).toEqual([
					id,
					6,
					true,
				]);
			}
			// One of the two, and the plugin reads the numbers before the bone.
			if (block?.includes('"hat_bone"')) {
				const on = numbersOf(HAT_BONE.exec(block)?.[1]?.trim(), " ");
				expect([id, on.length, on.every(Number.isFinite)]).toEqual([
					id,
					6,
					true,
				]);
				expect([id, block.includes('"hat_on"')]).toEqual([id, false]);
			}
		}
	});

	test("have the size its hats are placed for (#6858)", () => {
		const dir = "game/server/plugins/pets_tf2/";
		for (const [file, size] of [
			["pet.sp", "scale"],
			["stand.sp", "Pet_Drawn(type, scale)"],
		] as const) {
			const scales = [
				...read(dir + file).matchAll(/"m_flModelScale", (.+)\);/g),
			].map((m) => m[1]);
			expect([file, ...new Set(scales)]).toEqual([file, size]);
		}
		expect(read(`${dir}pet.sp`)).not.toContain("= Pet_Scale(");
	});

	test("hide, show and go with it", () => {
		const pet = read("game/server/plugins/pets_tf2/pet.sp");
		expect(pet).toContain("Hats_Hide(");
		expect(pet).toContain("Hats_Remove(");
		expect(body(pets, "void Hats_Keep(")).toContain("PetIsHidden(client)");
	});
});

describe("hats on a building", () => {
	test("take the place of the free one", () => {
		const main = read("game/server/plugins/buildinghats.sp");
		expect(main).toContain("!Set_Wanted(builder) && ");
		const check = body(sets, "void Set_Check(");
		expect(check).toContain("KillHat(building);");
		expect(check).toContain("Timer_ReHat");
	});

	test("are only equipped ones in Mann vs. Machine", () => {
		const main = read("game/server/plugins/buildinghats.sp");
		for (const name of [
			"bool PickHat(",
			"void ParseConfigurations(",
			"public Action Command_RerollHats(",
		]) {
			expect(body(main, name)).toContain("Set_OnlyOwn()");
		}
	});

	test("are on every server that has pets", () => {
		const idle = read("game/server/setup-addons.sh");
		expect(idle).toContain('TITAN_HUB_PLUGINS+=" buildinghats"');
	});

	test("hide while it is carried", () => {
		const check = body(sets, "void Set_Check(");
		expect(check).toContain('"m_bCarried"');
		expect(check).toContain('"m_bPlacing"');
	});

	test("never touch its health, size or hit area", () => {
		for (const source of [sets, sight]) {
			expect(source).not.toMatch(CHANGES_BUILDING);
			expect(source).not.toContain("SetEntProp(building");
		}
	});
});

describe("while edicts are short (#909)", () => {
	test("effects go first, then the hats on the lowest, then that one", () => {
		const values = defines(sets);
		const extra = values.get("SET_ROOM_EXTRA") ?? 0;
		expect(extra).toBeGreaterThan(0);
		expect(values.get("SET_ROOM_SHINE") ?? 0).toBeGreaterThan(extra);
		expect(body(sets, "static void DropIfLow(")).toContain(
			"room <= 0 ? 0 : (room <= SET_ROOM_EXTRA ? 1 : MINIHAT_LIMIT)"
		);
		expect(pets).toContain("#define HATS_ROOM   (ACT_ROOM + ACT_ROOM / 2)");
		expect(pets).toContain("#define HATS_SHINE  (2 * ACT_ROOM)");
		expect(body(pets, "void Hats_DropIfLow(")).toContain(
			"room <= ACT_ROOM ? 0 : Lowest(i) + 1"
		);
	});

	test("hats are made only while there is room for more than go", () => {
		const values = defines(sets);
		expect(values.get("SET_RESERVE_MVM") ?? 0).toBeGreaterThan(
			values.get("SET_REMOVE_MVM") ?? 0
		);
		expect(
			defines(include("common/entity.inc")).get("TITAN_ENTITY_RESERVE") ?? 0
		).toBeGreaterThan(values.get("SET_REMOVE") ?? 0);
	});
});
