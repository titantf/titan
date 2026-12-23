// Unusual effect list generator (`bun run game:unusuals`): the choice, names
// and order of effects, and the committed plugin tables against the server's
// allow-lists. The game files are not in the repo, so the generator runs here
// on a small schema.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { UNUSUAL_EFFECTS } from "../../packages/contracts/src/unusual-effect-list";
import {
	LOST_TRAIL_PARTICLES,
	LOST_TRAIL_SPECIAL,
	RESPAWN_EFFECTS_FREE,
	RESPAWN_EFFECTS_PLUS,
} from "../../packages/game-contract/src/domains/presentation-gamemodes/unusual-lists";
import { englishTokens } from "./gen-taunts";
import {
	buildLists,
	collectEffects,
	LOST_DATA_PATH,
	LOST_EXTRAS,
	RESPAWN_DATA_PATH,
	RESPAWN_EXTRAS,
	renderEffectRows,
	renderLostData,
	renderUnusualLists,
} from "./gen-unusuals";
import { parseKeyValues } from "./keyvalues";

const TRAILING_COMMA = /,$/u;
const TAUNT_FROM_TABLE =
	/int g_iLostTauntFrom\[\] =\r?\n\{\r?\n\t(?<from>\d+)\r?\n\};/u;

const ITEMS_GAME = `
"items_game"
{
	"attribute_controlled_attached_particles"
	{
		"other_particles" { "1" { "system" "superrare_confetti_green" } }
		"cosmetic_unusual_effects"
		{
			"13" { "system" "superrare_burning1" "attach_to_rootbone" "1" }
			"55" { "system" "unusual_orbit_cards_teamcolor_blue" }
			"54" { "system" "unusual_orbit_cards_teamcolor_red" }
			"406" { "system" "coin_spin" }
			"439" { "system" "unusual_gildedsnowflakes_teamcolor_red" }
		}
		"weapon_unusual_effects" { "701" { "system" "weapon_unusual_hot" } }
		"taunt_unusual_effects"
		{
			"3001" { "system" "utaunt_firework_teamcolor_red" }
			"3002" { "system" "utaunt_firework_teamcolor_blue" }
			"3253" { "system" "utaunt_winterwisp_green_parent" }
		}
	}
}`;

const ENGLISH = `
"lang"
{
	"Tokens"
	{
		"Attrib_Particle1" "Green Confetti"
		"Attrib_Particle13" "Burning Flames"
		"Attrib_Particle54" "Orbiting Cards"
		"Attrib_Particle439" "Gilded Snowflakes"
		"Attrib_Particle701" "Hot"
		"Attrib_Particle3001" "Showstopper"
		"attrib_particle3002" "Showstopper"
		"Attrib_Particle3253" "Mystic Snow Festival"
	}
}`;

function fixture() {
	return collectEffects(
		parseKeyValues(ITEMS_GAME),
		englishTokens(parseKeyValues(ENGLISH))
	);
}

describe("collectEffects", () => {
	test("takes hat, taunt and weapon effects only, newest first in each", () => {
		const { effects } = fixture();
		expect(effects.map((effect) => `${effect.kind} ${effect.id}`)).toEqual([
			"hat 439",
			"hat 55",
			"hat 54",
			"hat 13",
			"taunt 3253",
			"taunt 3002",
			"taunt 3001",
			"weapon 701",
		]);
	});

	test("a team colour without its own name takes its partner's", () => {
		const blue = fixture().effects.find((effect) => effect.id === 55);
		expect(blue).toMatchObject({ name: "Orbiting Cards", team: "blue" });
	});

	test("leaves out an effect the game gives no name", () => {
		expect(fixture().skipped).toEqual(["406 coin_spin"]);
	});

	test("stops on a name that breaks the menu value", () => {
		expect(() =>
			collectEffects(
				parseKeyValues(ITEMS_GAME),
				englishTokens(
					parseKeyValues(
						ENGLISH.replace('"Burning Flames"', '"Burning: Flames"')
					)
				)
			)
		).toThrow("Burning: Flames");
	});
});

describe("buildLists", () => {
	const lists = buildLists(fixture().effects);

	test("lost trails: hat effects, extras, then taunt effects, team in the name", () => {
		expect(lists.lost.slice(0, 4)).toEqual([
			["unusual_gildedsnowflakes_teamcolor_red", "Gilded Snowflakes (RED)"],
			["unusual_orbit_cards_teamcolor_blue", "Orbiting Cards (BLU)"],
			["unusual_orbit_cards_teamcolor_red", "Orbiting Cards (RED)"],
			["superrare_burning1", "Burning Flames"],
		]);
		expect(lists.lost.slice(4, lists.lostTauntFrom)).toEqual(LOST_EXTRAS);
		expect(lists.lost.slice(lists.lostTauntFrom)).toEqual([
			["utaunt_winterwisp_green_parent", "Mystic Snow Festival"],
			["utaunt_firework_teamcolor_blue", "Showstopper (BLU)"],
			["utaunt_firework_teamcolor_red", "Showstopper (RED)"],
		]);
	});

	test("special: taunt indexes, one per team-coloured effect", () => {
		expect(lists.special).toEqual([
			["3253", "Mystic Snow Festival"],
			["3001", "Showstopper (Team Colored)"],
		]);
	});

	test("respawn: taunt effects, then the other particles", () => {
		expect(lists.respawnPlus.slice(0, 3).map(([value]) => value)).toEqual([
			"utaunt_winterwisp_green_parent",
			"utaunt_firework_teamcolor_blue",
			"utaunt_firework_teamcolor_red",
		]);
		expect(lists.respawnPlus.slice(3)).toEqual(RESPAWN_EXTRAS);
	});

	test("renders the plugin table and the contract", () => {
		expect(renderLostData(lists)).toContain(
			`int g_iLostTauntFrom[] =\n{\n\t${lists.lostTauntFrom}\n};\n`
		);
		expect(renderUnusualLists(lists)).toContain(
			'export const LOST_TRAIL_SPECIAL = [\n\t"3253",\n\t"3001",\n] as const;'
		);
	});
});

describe("renderEffectRows", () => {
	test("one row per effect; a team-coloured one once, by its red id", () => {
		const rows = renderEffectRows(fixture().effects)
			.flatMap(([, text]) => text.split("\n"))
			.filter((line) => line.startsWith("\t"))
			.map((line) => JSON.parse(line.trim().replace(TRAILING_COMMA, "")));
		expect(rows).toEqual([
			"439|hat|unusual_gildedsnowflakes_teamcolor_red|Gilded Snowflakes",
			"54|hat|unusual_orbit_cards_teamcolor_red|Orbiting Cards",
			"13|hat|superrare_burning1|Burning Flames",
			"3253|taunt|utaunt_winterwisp_green_parent|Mystic Snow Festival",
			"3001|taunt|utaunt_firework_teamcolor_red|Showstopper",
			"701|weapon|weapon_unusual_hot|Hot",
		]);
	});

	test("the committed rows hold every effect of the plugin tables", () => {
		const systems = new Set(UNUSUAL_EFFECTS.map((effect) => effect.system));
		const extras = new Set(LOST_EXTRAS.map(([value]) => value));
		const missing = LOST_TRAIL_PARTICLES.filter(
			(value) =>
				!(
					systems.has(value) ||
					systems.has(value.replace("teamcolor_blue", "teamcolor_red")) ||
					extras.has(value)
				)
		);
		expect(missing).toEqual([]);
	});
});

/** The string items of `char name[][] = { ... };` in a committed plugin table. */
function spTable(path: string, name: string): string[] {
	const text = readFileSync(join(import.meta.dir, "..", "..", path), "utf8");
	const start = text.indexOf(`char ${name}[][] =`);
	expect(start).toBeGreaterThan(-1);
	const open = text.indexOf("{", start);
	const body = text.slice(open + 1, text.indexOf("};", open));
	return body
		.split("\n")
		.map((line) => line.trim().replace(TRAILING_COMMA, ""))
		.filter(Boolean)
		.map((line) => JSON.parse(line) as string);
}

describe("committed lists", () => {
	const lostText = readFileSync(
		join(import.meta.dir, "..", "..", LOST_DATA_PATH),
		"utf8"
	);
	const tauntFrom = Number(TAUNT_FROM_TABLE.exec(lostText)?.[1]);
	const particles = spTable(LOST_DATA_PATH, "g_sLostParticles");

	test("the plugin tables and the server's allow-lists hold the same values", () => {
		expect(particles).toEqual([...LOST_TRAIL_PARTICLES]);
		expect(spTable(LOST_DATA_PATH, "g_sLostSpecial")).toEqual([
			...LOST_TRAIL_SPECIAL,
		]);
		expect(spTable(RESPAWN_DATA_PATH, "g_sRespawnFree")).toEqual([
			...RESPAWN_EFFECTS_FREE,
		]);
		expect(spTable(RESPAWN_DATA_PATH, "g_sRespawnPlus")).toEqual([
			...RESPAWN_EFFECTS_PLUS,
		]);
	});

	test("one name per value, no value twice, menu-safe names", () => {
		for (const [path, values, names] of [
			[LOST_DATA_PATH, "g_sLostParticles", "g_sLostNames"],
			[LOST_DATA_PATH, "g_sLostSpecial", "g_sLostSpecialNames"],
			[RESPAWN_DATA_PATH, "g_sRespawnFree", "g_sRespawnFreeNames"],
			[RESPAWN_DATA_PATH, "g_sRespawnPlus", "g_sRespawnPlusNames"],
		] as const) {
			const valueList = spTable(path, values);
			const nameList = spTable(path, names);
			expect(nameList.length).toBe(valueList.length);
			expect(new Set(valueList).size).toBe(valueList.length);
			// Menu info is `value:name` in a 96-byte buffer, split on ':'.
			for (const [i, value] of valueList.entries()) {
				expect(`${value}:${nameList[i]}`.length).toBeLessThan(96);
				expect(nameList[i]).not.toContain(":");
				expect(value.length).toBeLessThan(64);
			}
		}
	});

	test("hat effects come before g_iLostTauntFrom, taunt effects after", () => {
		expect(tauntFrom).toBeGreaterThan(0);
		expect(tauntFrom).toBeLessThan(particles.length);
		expect(
			particles.slice(tauntFrom).every((value) => value.startsWith("utaunt_"))
		).toBe(true);
		expect(
			particles.slice(0, tauntFrom).some((value) => value.startsWith("utaunt_"))
		).toBe(false);
	});

	test("holds the effects up to Smissmas 2025", () => {
		// Gilded Snowflakes (hat 439) and Mystic Snow Festival (taunt 3253).
		expect(particles).toContain("unusual_gildedsnowflakes_teamcolor_red");
		expect(LOST_TRAIL_SPECIAL).toContain("3253");
		expect(RESPAWN_EFFECTS_PLUS).toContain("utaunt_winterwisp_green_parent");
	});
});
