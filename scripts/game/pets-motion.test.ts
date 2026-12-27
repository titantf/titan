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
const MOTION = read("game/server/plugins/pets_tf2/motion.sp");
const ANIM = read("game/server/plugins/pets_tf2/anim.sp");
const ACTS = ["acts", "parts", "stages", "near", "minime"]
	.map((file) => read(`game/server/plugins/pets_tf2/${file}.sp`))
	.join("\n");
const PLUGIN = read("game/server/plugins/pets_tf2.sp");
const PET_BLOCK = /\n\t"(\d+)"\s*\n\t\{(.*?)\n\t\}/gs;
const KEY_VALUE = /\n\t\t"(\w+)"\s+"([^"]*)"/g;
const MOTION_LIST = /g_MotionName\[MOTION_COUNT\]\[\] = \{(.*?)\}/;
const ACT_LIST = /g_ActWord\[ACT_COUNT\]\[\] = \{(.*?)\}/;
const ACT_COUNT = /#define ACT_COUNT\s+(\d+)/;
const PART = /^models\/[\w/]+\.mdl \w+( (rate:\d+|\w+))?$/;
const PART_KEY = /^part_[1-6]$/;
const ACT_MODEL = /^model_(near|act|done|hurt_[1-4])$/;
const DAMAGE = /SDKHooks_TakeDamage|TF2_AddCondition|"solid", "[^0]"/;
const WORD = /"(\w+)"/g;
const MOST_MOMENTS = /#define ANIM_MOMENTS\s+(\d+)/;
const NEW_ENTITY = /CreateEntityByName/g;
const MERGE_ONLY = /^#define EF_MERGE\s+0x01$/m;
const NAME = /^\w+$/;
const THREE_NUMBERS = /^(-?\d+(\.\d+)?( |$)){3}/;
const MOMENT = /^\w+(@0?\.\d+-(0?\.\d+|1(\.0+)?))?$/;

const MOTION_WORDS = MOTION.match(MOTION_LIST)?.[1] ?? "";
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

const NUMBERS = ["move_rate", "height_rest", "lift", "turn"];
const ANIMATIONS = ["anim_idle", "anim_walk", "anim_jump"];
const SETTINGS = [...NUMBERS, "motion", "idle_extra", "anim_kill"];

describe("the parts of a pet", () => {
	test("sit at its origin, also when they share no bone with it", () => {
		// With EF_BONEMERGE_FASTCULL (0x80) the Rome tank's wheels hung above it (#2078).
		expect(ACTS).toMatch(MERGE_ONLY);
	});
});

describe("pets.cfg movement and animations", () => {
	test("every pet has its three animations and no setting twice", () => {
		expect(PETS).toHaveLength(161);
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
			// only a moment can be two animations in a row; the plugin reads the kill one as a single name
			expect(pet(number).get("anim_kill") ?? "").not.toContain("+");
			for (const moment of [...moments, pet(number).get("anim_kill") ?? ""]) {
				const parts = moment === "" ? [] : moment.split("+");
				expect(parts.length).toBeLessThanOrEqual(2);
				for (const part of parts) {
					expect(part).toMatch(MOMENT);
				}
			}
		}
	});

	test("the crocodile waddles on the ground (#2011)", () => {
		const crocodile = pet(45);
		expect(crocodile.get("name")).toContain("Crocodile");
		// Its walk is a still pose, so the code moves it. Its origin is in its body, above its feet.
		expect(crocodile.get("motion")).toBe("waddle");
		expect(crocodile.get("height_type")).toBe("1");
		expect(crocodile.get("feet")).toBe("0 0 -15.7");
		expect(crocodile.get("anim_kill")).toStartWith("attack");
		// "swimming" carries the model round in a wide circle, away from its owner.
		expect(crocodile.get("anim_walk")).not.toStartWith("swimming");
	});

	test("feet and wheels are three numbers each, wheels only for vehicles (#1605)", () => {
		for (const key of ["feet", "wheels"]) {
			expect(CONFIG).toContain(`kv.GetVector("${key}"`);
			const used = PETS.filter(({ number }) => pet(number).has(key));
			expect(used.length).toBeGreaterThan(0);
			for (const { number } of used) {
				expect(pet(number).get(key)).toMatch(THREE_NUMBERS);
				if (key === "wheels") {
					expect(pet(number).get("motion")).toBe("drive");
				}
			}
		}
	});

	test("the engine carries the pet: only its own SetMoveType sets the move type", () => {
		expect(MOVE).toContain("self.SetMoveType(8, 0)");
		expect(MOVE).not.toContain("SetEntityMoveType(pet");
	});

	test("every pet entity gets its run pose, one that walks too (#2011)", () => {
		expect(MOTION).toContain('[\\"move_x\\",\\"move_scale\\"]');
		for (const file of ["acts", "move", "walk-look"]) {
			expect(read(`game/server/plugins/pets_tf2/${file}.sp`)).toContain(
				"Motion_Poses(pet);"
			);
		}
		expect(read("game/server/plugins/pets_tf2/walk.sp")).toContain(
			"Look_Start(client, pet, pos);"
		);
	});

	test("the pigeon is a pigeon", () => {
		expect(pet(20).get("name")).toContain("Pigeon");
		expect(pet(20).get("model")).toBe("models/pigeon.mdl");
	});
});

describe("pets that do things (#1605)", () => {
	const words = [...(ACTS.match(ACT_LIST)?.[1] ?? "").matchAll(WORD)].map(
		([, word]) => word ?? ""
	);

	test("every act in pets.cfg is one the plugin has, and each is used", () => {
		expect(words).toHaveLength(Number(PLUGIN.match(ACT_COUNT)?.[1]));
		const used = PETS.flatMap(({ number }) =>
			(pet(number).get("acts") ?? "").split(" ").filter(Boolean)
		);
		expect(new Set(used)).toEqual(new Set(words));
	});

	test("parts and other models are written as the plugin reads them", () => {
		for (const { keys, number } of PETS) {
			const parts = keys.filter(([key]) => key.startsWith("part_"));
			expect([number, parts.map(([key]) => key)]).toEqual([
				number,
				parts.map((_, i) => `part_${i + 1}`),
			]);
			for (const [key, value] of parts) {
				expect(key).toMatch(PART_KEY);
				expect(value).toMatch(PART);
			}
			for (const [key, value] of keys) {
				if (ACT_MODEL.test(key)) {
					expect(value).toEndWith(".mdl");
				}
			}
		}
	});

	test("an act has the models and animation it needs", () => {
		for (const { number } of PETS) {
			const keys = pet(number);
			const acts = (keys.get("acts") ?? "").split(" ");
			if (acts.includes("spikes")) {
				expect(keys.has("model_near")).toBe(true);
			}
			if (acts.includes("build")) {
				expect(keys.has("model_act") && keys.has("model_done")).toBe(true);
			}
			if (acts.includes("build") || acts.includes("pop")) {
				expect(keys.get("anim_act")).toMatch(NAME);
			}
		}
	});

	test("they are harmless, and parts go before pets when entities are short", () => {
		expect(ACTS).not.toMatch(DAMAGE);
		expect(read("game/server/plugins/pets_tf2/room.sp")).toContain(
			"Acts_DropIfLow();"
		);
		expect(ACTS.match(NEW_ENTITY)).toHaveLength(1);
	});
});

/** The body of a SourcePawn function, from its signature to the closing brace. */
const body = (source: string, signature: string): string => {
	const start = source.indexOf(`\n${signature}\n{`);
	if (start === -1) {
		throw new Error(`${signature} not found`);
	}
	return source.slice(start, source.indexOf("\n}", start));
};

describe("what a pet lost for a while comes back", () => {
	test("its parts, when there is room again, and each only once", () => {
		expect(body(PLUGIN, "public Action Timer_Missing(Handle timer)")).toContain(
			"Parts_Keep(i);"
		);
		const keep = body(ACTS, "void Parts_Keep(int client)");
		expect(keep).toContain("!PetIsHidden(client)");
		expect(keep).toContain("Parts_Add(client, pet, type);");
		// A second copy of a part would stay behind when the pet goes.
		const add = body(ACTS, "void Parts_Add(int client, int pet, int type)");
		const has = add.indexOf("Parts_Get(client, n - 1) != -1");
		expect(has).toBeGreaterThan(-1);
		expect(has).toBeLessThan(add.indexOf("Parts_New("));
	});

	test("the clothes of a Mini-Me, which count as worn only when they fit", () => {
		const dress = body(ACTS, "void Mini_Dress(int client, int pet, int type)");
		const room = dress.indexOf("!Parts_Room(count)");
		expect(room).toBeGreaterThan(-1);
		expect(room).toBeLessThan(dress.indexOf(".outfit = outfit;"));
		expect(body(ACTS, "void Acts_DropIfLow()")).toContain(".outfit = 0;");
	});

	test("the pet itself after a Dead Ringer, without a greeting", () => {
		const death = body(
			PLUGIN,
			"public void Event_Death(Event event, const char[] name, bool dontBroadcast)"
		);
		const feign = death.indexOf("TF_DEATHFLAG_DEADRINGER");
		expect(feign).toBeGreaterThan(death.indexOf("KillPet(client, true);"));
		expect(death.indexOf("Room_Away(client);")).toBeGreaterThan(feign);
	});
});

describe("pets_tf2 movement", () => {
	test("the check runs when pets.cfg was read and adds no lasting entity", () => {
		expect(PLUGIN).toContain("if (!g_PetsChecked)");
		expect(PLUGIN).toContain("\t\tPets_CheckAll();");
		expect(CONFIG).toContain("g_PetsChecked = Anim_CheckAll();");
		expect(ANIM.match(NEW_ENTITY)).toHaveLength(1);
		expect(ANIM).toContain("RemoveEntity(probe);");
		expect(MOVE).not.toContain("CreateEntityByName");
	});
});
