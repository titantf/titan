// pets_tf2 (#1444): a free list for everyone and a separate Titan+ list. These
// pins keep every pet that was ever free free, the pet numbers players have
// saved in their cookies (#419 reads them too), the lists and numbers on the
// site, and the Titan+ check in the menu and at spawn. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GAME_PERKS } from "../../apps/web/src/components/commerce/plus-perks";
import {
	FREE_PETS,
	PLUS_PETS,
} from "../../apps/web/src/components/commerce/plus-pets";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const PET_BLOCK = /\n\t"(\d+)"\s*\n\t\{(.*?)\n\t\}/gs;
const KEY_VALUE = /\n\t\t"(\w+)"\s+"([^"]*)"/g;

const PETS = [
	...read("game/tf/addons/sourcemod/configs/pets.cfg").matchAll(PET_BLOCK),
].map(([, number, block]) => {
	const keys = new Map(
		[...(block ?? "").matchAll(KEY_VALUE)].map((m) => [m[1], m[2] ?? ""])
	);
	return {
		flag: keys.get("adminflag"),
		model: keys.get("model"),
		name: keys.get("name")?.trim() ?? "",
		number: Number(number),
	};
});
const named = (flag: string) =>
	PETS.filter((pet) => pet.flag === flag).map((pet) => pet.name);

const PLUGIN = read("game/server/plugins/pets_tf2.sp");
const ACCESS = read("game/server/plugins/pets_tf2/access.sp");
const MENUS = read("game/server/plugins/pets_tf2/menus.sp");
/** The body of a SourcePawn function, from its signature to the closing brace. */
const body = (source: string, signature: string): string => {
	const start = source.indexOf(`\n${signature}\n{`);
	if (start === -1) {
		throw new Error(`${signature} not found`);
	}
	return source.slice(start, source.indexOf("\n}", start));
};

/** Free before #1444 (pets.cfg of 13 Dec 2026): these never get locked. */
const ALWAYS_FREE = [
	1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
	24, 25, 27, 28, 29, 30, 31, 32, 33, 34, 35,
];

/** Pet 1 is first. Add new pets at the end; never move, rename or reuse one. */
const NUMBERED = [
	"Seal",
	"Seal (Sleepy)",
	"Seal (Turtle)",
	"Seal (Flying)",
	"Baby Seal",
	"Baby Seal (Sleepy)",
	"Baby Seal (Turtle)",
	"Baby Seal (Flying)",
	"Cosmetic Case (Community)",
	"Cosmetic Case (Official)",
	"Cosmetic Case (Smissmas)",
	"Warpaint Case",
	"Scream Fortress Case",
	"Halloween 2015 Case",
	"Halloween 2021 Case",
	"Hugcrab",
	"Black Hugcrab",
	"Crow",
	"Seagull",
	"Pigeon",
	"Doggy Dog",
	"Alyx",
	"GMan",
	"Kleiner",
	"Breen",
	"Antlion",
	"Antlion Guard",
	"Vortiguant",
	"Stalker",
	"Strider",
	"Synth",
	"Classic Zombie",
	"Half Zombie",
	"Fast Zombie",
	"Poison Zombie",
	"Ghost Gargoyle",
	"Gargoyle",
	"Bonus Duck",
	"TF2 Ghost w/o Hat",
	"TF2 Ghost w/ Hat",
	"MvM Tank",
	"Balloonicorn",
	"Reinballoonicorn",
	"Balloonicorpse",
	"Crocodile",
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavy",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
	"Yeti",
	"Target Scout",
	"Target Soldier",
	"Target Pyro",
	"Target Demoman",
	"Target Heavy",
	"Target Engineer",
	"Target Medic",
	"Target Sniper",
	"Target Spy",
	"Target Yeti",
	"Watermelon",
	"Resupply Locker",
	"Palm Tree",
	"Lvl 1 Sentry",
	"Lvl 2 Sentry",
	"Lvl 3 Sentry",
	"Mini Sentry",
	"Dispenser",
	"Harry",
	"Harry (Sleeping)",
	"Harry (Villainous)",
	"Frog",
	"Payload Bomb",
	"Halloween Gift",
	"Pumpkin",
	"Cake",
	"Control Point",
	"Sledder's Sidekick",
	"Spycrab",
	"Resupply Locker (Medieval)",
	"Cactus",
	"Cactus (Space)",
	"Moon Cube",
	"Merasmus",
	"Monoculus",
	"Bombonomicon",
	"Headless Horseless Hatman",
	"Tank",
	"Tank (Rome)",
	"Tank (Soldier)",
	"Sentry Buster",
	"Bot Worker A",
	"Bot Worker B",
	"Bot Worker C",
	"Bot Worker A (small)",
	"Flask Vial",
	"Target Duck",
	"Cow",
	"Robot Scout",
	"Robot Soldier",
	"Robot Pyro",
	"Robot Demoman",
	"Robot Heavy",
	"Robot Engineer",
	"Robot Medic",
	"Robot Sniper",
	"Robot Spy",
	"Robot Scout Boss",
	"Robot Soldier Boss",
	"Robot Pyro Boss",
	"Robot Demoman Boss",
	"Robot Heavy Boss",
	"Skeleton",
	"Casual Badge",
	"Competitive Badge",
	"Crystal Ball (Green)",
	"Crystal Ball (Purple)",
	"Chaotic Crystal (Blue)",
	"Chaotic Crystal (Red)",
	"Chaotic Crystal (Big)",
	"Combine APC",
	"Train",
	"Pickup Truck",
	"Landrover",
	"Camper",
	"Dumptruck",
	"Bus",
	"Ambulance",
	"Helicopter",
	"UFO",
	"Seal (Tiny)",
	"Seal (Mega)",
];

describe("pets.cfg groups (#1444)", () => {
	test("no pet that was free is locked", () => {
		const free = PETS.filter((p) => p.flag === "").map((p) => p.number);
		expect(ALWAYS_FREE.filter((number) => !free.includes(number))).toEqual([]);
	});

	test("the pets the issue asks for are free", () => {
		expect(named("")).toEqual(
			expect.arrayContaining([
				"Balloonicorn",
				"Frog",
				"Mini Sentry",
				"Pumpkin",
				"Skeleton",
				"Spycrab",
				"Watermelon",
			])
		);
	});

	test("every other pet is Titan+ or staff", () => {
		expect(new Set(PETS.map((pet) => pet.flag))).toEqual(
			new Set(["", "b", "t"])
		);
		expect(named("b")).toEqual(["Seal (Tiny)", "Seal (Mega)"]);
	});

	test("a pet keeps its number: players have it saved", () => {
		expect(PETS.map((pet) => pet.number)).toEqual(PETS.map((_, i) => i + 1));
		expect(PETS.slice(0, NUMBERED.length).map((pet) => pet.name)).toEqual(
			NUMBERED
		);
	});

	test("every pet has a model", () => {
		expect(PETS.filter((pet) => !pet.model?.endsWith(".mdl"))).toEqual([]);
	});
});

describe("the site shows the same lists (#1444)", () => {
	test("the Pets tab of the Titan+ page", () => {
		expect<readonly string[]>(FREE_PETS).toEqual(named(""));
		expect<readonly string[]>(PLUS_PETS).toEqual(named("t"));
	});

	test("the numbers in the perk card, the docs and the help article", () => {
		const free = FREE_PETS.length;
		const plus = PLUS_PETS.length;
		expect(GAME_PERKS.find((perk) => perk.title === "Pets")?.description).toBe(
			`${plus} more companions to follow you to the battlefield. ${free} other pets are free for everyone.`
		);
		expect(read("apps/fumadocs/content/docs/economy/titan-plus.mdx")).toContain(
			`${free} pets are free for everyone, ${plus} need Titan+.`
		);
		expect(
			read("apps/server/src/services/support/help/pack/plus.ts")
		).toContain(
			`${plus} Titan+ pets with \\\`!pets\\\`. Another ${free} pets are free`
		);
	});
});

describe("pets_tf2 checks Titan+ (#1444)", () => {
	test("the status comes from the account, and a passed end date ends it", () => {
		const status = body(ACCESS, "static void Access_Read(int client)");
		expect(status).toContain('"profile.plus.active"');
		expect(status).toContain('"profile.plus.expiresAt"');
		expect(status).toContain("expires <= TitanAPI_Now()");
	});

	test("a pet is checked at spawn, while it is out and when it is chosen", () => {
		expect(body(PLUGIN, "int PetType(int client)")).toContain(
			"PetAllowed(client, type)"
		);
		const spawn = body(
			PLUGIN,
			"public void Event_Spawn(Event event, const char[] name, bool dontBroadcast)"
		);
		expect(spawn.indexOf("Access_Check(client);")).toBeGreaterThan(-1);
		expect(spawn.indexOf("Access_Check(client);")).toBeLessThan(
			spawn.indexOf("SpawnPet(client);")
		);
		expect(body(PLUGIN, "public Action Timer_Missing(Handle timer)")).toContain(
			"Access_Check(i);"
		);
		const adopt = body(MENUS, "static void Adopt(int client, int type)");
		expect(adopt.indexOf("Access_Refuse(client, type);")).toBeGreaterThan(-1);
		expect(adopt.indexOf("Access_Refuse(client, type);")).toBeLessThan(
			adopt.indexOf("g_cType.Set(")
		);
	});

	test("the saved pet stays saved when Titan+ ends", () => {
		expect(ACCESS).not.toContain("g_cType");
		expect(ACCESS).not.toContain("g_Type[client] =");
	});

	test("the cookies keep their names, and are all read again on each call (#419)", () => {
		const cached = body(
			PLUGIN,
			"public void OnClientCookiesCached(int client)"
		);
		for (const [cookie, name] of [
			["g_cType", "sm_pets_type"],
			["g_cColor", "sm_pets_color"],
			["g_cSkin", "sm_pets_skin"],
			["g_cName", "sm_pets_name"],
		]) {
			expect(PLUGIN).toContain(`${cookie} = new Cookie("${name}"`);
			expect(cached).toContain(`${cookie}.Get(client, `);
		}
	});
});
