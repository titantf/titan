// pets_tf2 (#1606): how each pet moves and which animations it plays. The names themselves are checked against
// the models on the servers ("[pets] animations:" in the log); these pins keep the settings readable for the
// plugin and the known wrong names out. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const CONFIG = read("game/server/plugins/pets_tf2/config.sp");
const MOVE = read("game/server/plugins/pets_tf2/move.sp");
const ANIM = read("game/server/plugins/pets_tf2/anim.sp");
const PET_BLOCK = /\n\t"(\d+)"\s*\n\t\{(.*?)\n\t\}/gs;
const KEY_VALUE = /\n\t\t"(\w+)"\s+"([^"]*)"/g;
const MOTION_LIST = /g_MotionName\[MOTION_COUNT\]\[\] = \{(.*?)\}/;
const WORD = /"(\w+)"/g;
const MOST_MOMENTS = /#define ANIM_MOMENTS\s+(\d+)/;
const NEW_ENTITY = /CreateEntityByName/g;
const NAME = /^\w+$/;
const MOMENT = /^\w+(@0?\.\d+-(0?\.\d+|1(\.0+)?))?$/;

const MOTION_WORDS = MOVE.match(MOTION_LIST)?.[1] ?? "";
const MOTIONS = [...MOTION_WORDS.matchAll(WORD)].map(([, word]) => word);

const PETS = [
	...read("game/tf/addons/sourcemod/configs/pets.cfg").matchAll(PET_BLOCK),
].map(([, number, block]) => ({
	keys: [...(block ?? "").matchAll(KEY_VALUE)].map(
		([, key, value]) => [key ?? "", value ?? ""] as const
	),
	number: Number(number),
}));
const pet = (number: number) =>
	new Map(PETS.find((entry) => entry.number === number)?.keys);

const NUMBERS = ["move_rate", "jump_fall", "height_rest", "lift", "turn"];
const ANIMATIONS = ["anim_idle", "anim_walk", "anim_jump"];
const SETTINGS = [...NUMBERS, "motion", "idle_extra", "anim_kill"];

describe("pets.cfg movement and animations", () => {
	test("every pet has its three animations and no setting twice", () => {
		expect(PETS).toHaveLength(137);
		for (const { keys, number } of PETS) {
			const names = keys
				.map(([key]) => key)
				.filter((key) => [...ANIMATIONS, ...SETTINGS].includes(key));
			expect([number, new Set(names).size]).toEqual([number, names.length]);
			for (const key of ANIMATIONS) {
				expect(pet(number).get(key)).toMatch(NAME);
			}
		}
	});

	test("the plugin reads every movement setting that is used", () => {
		expect(MOTIONS).toContain("glide");
		const used = new Set(PETS.flatMap(({ keys }) => keys.map(([key]) => key)));
		for (const key of SETTINGS) {
			expect([key, used.has(key), CONFIG.includes(`"${key}"`)]).toEqual([
				key,
				true,
				true,
			]);
		}
		for (const { keys, number } of PETS) {
			for (const [key, value] of keys) {
				if (key === "motion") {
					expect(MOTIONS).toContain(value);
				}
				if (NUMBERS.includes(key)) {
					expect([number, key, Number.isFinite(Number(value))]).toEqual([
						number,
						key,
						true,
					]);
				}
			}
		}
	});

	test("moments are names the plugin can split, and fit its limits", () => {
		const most = Number(ANIM.match(MOST_MOMENTS)?.[1]);
		for (const { number } of PETS) {
			const extra = pet(number).get("idle_extra") ?? "";
			const moments = extra === "" ? [] : extra.split(" ");
			expect(moments.length).toBeLessThanOrEqual(most);
			expect(extra.length).toBeLessThan(256);
			for (const moment of [...moments, pet(number).get("anim_kill") ?? ""]) {
				const parts = moment === "" ? [] : moment.split("+");
				expect(parts.length).toBeLessThanOrEqual(2);
				for (const part of parts) {
					expect(part).toMatch(MOMENT);
				}
			}
		}
	});

	test("the crocodile rests on the ground and dives only on a long fall", () => {
		const crocodile = pet(45);
		expect(crocodile.get("name")).toContain("Crocodile");
		expect(crocodile.get("anim_jump")).toBe("dive");
		expect(Number(crocodile.get("jump_fall"))).toBeGreaterThan(300);
		expect(Number(crocodile.get("height_rest"))).toBeGreaterThanOrEqual(0);
		expect(crocodile.get("anim_kill")).toStartWith("attack");
		// "swimming" carries the model round in a wide circle, away from its owner.
		expect(crocodile.get("anim_walk")).not.toStartWith("swimming");
	});

	test("the pigeon is a pigeon", () => {
		expect(pet(20).get("name")).toContain("Pigeon");
		expect(pet(20).get("model")).toBe("models/pigeon.mdl");
	});
});

describe("pets_tf2 movement", () => {
	test("the check runs on every map and adds no lasting entity", () => {
		expect(read("game/server/plugins/pets_tf2.sp")).toContain(
			"Anim_CheckAll();"
		);
		expect(ANIM.match(NEW_ENTITY)).toHaveLength(1);
		expect(ANIM).toContain("RemoveEntity(probe);");
		expect(MOVE).not.toContain("CreateEntityByName");
	});
});
