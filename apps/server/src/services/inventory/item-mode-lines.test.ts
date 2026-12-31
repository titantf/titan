// The MvM and Slender Fortress lines of an item's text, read against the game
// plugins that hold the rules, so a new rule there needs its line here.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	ITEM_TYPE_EXPLANATIONS,
	itemTypeExplanation,
} from "@hype/contracts/item-schema";
import { CONSUMABLE_FUNCTIONS } from "@hype/game-contract";

import {
	CONSUMABLE_MODE_RULES,
	type ConsumableModeRule,
	itemExplanation,
	TITLE_EXPLANATION,
	TYPE_MODE_LINES,
	UNUSABLE_EXPLANATION,
} from "./item-mode-lines";
import { deliverableItems } from "./released-items";

const GAME = join(import.meta.dir, "../../../../../game");
const PLUGINS = join(GAME, "tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const consumables = (file: string) =>
	read(join(PLUGINS, "titan-consumables", `${file}.sp`));

const MACRO = /#define (\w+)\s+"(Item_\w+)"/gu;
const NAMED = /"(Item_\w+)"|\b([A-Z][A-Z_]+)\b/gu;
/** `if (…) { … }` with nothing nested, as Slots_ModeAllows is written. */
const GUARD = /if \(([^{}]+)\)\s*\{([^{}]*)\}/gu;
const GIANTS = /s_sGiantFunction\[GIANT_KINDS\]\[\] = \{([^}]+)\}/u;
const AREA = /Aoe_Define\(\d+, "(Item_\w+)"/gu;

const macros = new Map<string, string>();
for (const file of readdirSync(join(PLUGINS, "titan-consumables"))) {
	if (file.endsWith(".sp")) {
		const source = read(join(PLUGINS, "titan-consumables", file));
		for (const [, macro = "", fn = ""] of source.matchAll(MACRO)) {
			macros.set(macro, fn);
		}
	}
}

/** The items a piece of plugin code names, by their function or its macro. */
const named = (code: string): string[] =>
	[...code.matchAll(NAMED)].flatMap(([, fn, macro = ""]) => {
		const name = fn ?? macros.get(macro);
		return name ? [name] : [];
	});

/** The code of one plugin function. */
const body = (file: string, signature: string): string => {
	const source = consumables(file);
	const start = source.indexOf(`\n${signature}`);
	if (start === -1) {
		throw new Error(`Not in ${file}.sp any more: ${signature}`);
	}
	return source.slice(start, source.indexOf("\n}", start));
};

const ruleOf = (fn: string): ConsumableModeRule | undefined =>
	(Object.keys(CONSUMABLE_MODE_RULES) as ConsumableModeRule[]).find((rule) =>
		(CONSUMABLE_MODE_RULES[rule] as readonly string[]).includes(fn)
	);
const rulesOf = (fns: string[]) => [...new Set(fns.map(ruleOf))];

/** The rule that the answer of a branch of Slots_ModeAllows stands for. */
const ruleOfAnswer = (answer: string): ConsumableModeRule | undefined => {
	if (
		answer.includes("Gamemode_SharedCheatRules()") ||
		answer.includes("!Gamemode_IsMvM()")
	) {
		return "neither";
	}
	if (answer.includes("Gamemode_IsNormalMode()")) {
		return "wave";
	}
	if (answer.includes("Gamemode_IsMvM()")) {
		return "mvm";
	}
	return answer.includes("Gamemode_IsSF2()") ||
		answer.includes("Gamemode_IsVSH()")
		? "own"
		: undefined;
};

const text = (fn: string, description = "") =>
	itemExplanation({ description, function: fn, type: "Consumable" }) ?? "";
const base = itemTypeExplanation("Consumable") ?? "";

describe("the rules of the consumables", () => {
	test("each consumable has one rule, or needs none", () => {
		const listed = Object.values(CONSUMABLE_MODE_RULES).flat();
		expect(new Set(listed).size).toBe(listed.length);
		const without = CONSUMABLE_FUNCTIONS.filter((fn) => !ruleOf(fn));
		// The cash packs, the Tour Ticket, the spells, the Fireworks Show and the
		// items that only give something to the account need no running round
		// (Slots_IgnoresRound).
		const account = named(body("results", "bool Results_IsServerSide("));
		const free = (fn: string) =>
			fn.startsWith("Item_MvM") ||
			fn.startsWith("Item_Spell") ||
			fn === "Item_FireworksShow" ||
			account.includes(fn);
		expect(without.filter((fn) => !free(fn))).toEqual([]);
		const ignores = body("slots_rules", "bool Slots_IgnoresRound(");
		for (const part of [
			"CashPack_Size(fn)",
			"TOURTICKET_FUNCTION",
			"TitanSpell_Index(fn)",
			"FIREWORKS_FUNCTION",
			"Results_IsServerSide(fn)",
		]) {
			expect(ignores).toContain(part);
		}
	});

	test("are the ones of the slot gate", () => {
		const gate = body("slots_rules", "bool Slots_ModeAllows(");
		const seen = new Set<ConsumableModeRule>();
		for (const [, condition = "", answer = ""] of gate.matchAll(GUARD)) {
			const rule = ruleOfAnswer(answer);
			const fns = named(condition);
			if (rule && fns.length > 0) {
				seen.add(rule);
				expect(fns.filter((fn) => ruleOf(fn) !== rule)).toEqual([]);
			}
		}
		expect([...seen].sort()).toEqual(["mvm", "neither", "own", "wave"]);
	});

	test("are the ones of the groups the gate asks", () => {
		const list = (file: string, name: string) =>
			rulesOf(named(body(file, `bool ${name}(const char[] fn)`)));
		expect(list("extras", "Extra_Is")).toEqual(["neither"]);
		expect(list("spectacle", "Spectacle_Spawns")).toEqual(["neither"]);
		expect(list("trick", "Trick_Is")).toEqual(["wave"]);
		expect(list("rtdall", "RtdAll_Is")).toEqual(["wave"]);
		expect(list("royaleemote", "RoyaleEmote_Is")).toEqual(["wave"]);
		const giants = GIANTS.exec(consumables("giant"))?.[1] ?? "";
		expect(named(giants)).toHaveLength(3);
		expect(rulesOf(named(giants))).toEqual(["wave"]);
	});

	test("are the ones of the Slender ghosts", () => {
		const area = [...consumables("aoe").matchAll(AREA)].map(([, fn]) => fn);
		expect(
			[...area, "Item_GlowingDust"]
				.filter((fn) => fn !== "Item_AbyssBreak")
				.sort()
		).toEqual([...CONSUMABLE_MODE_RULES.ghost].sort());
		const slender = body("slender", "static SlenderItem Slender_ItemOf(");
		expect(slender).toContain('"Item_GlowingDust"');
		expect(slender).toContain('"Item_SpaceWarp"');
		// Nobody comes back into a Slender round with a Reanimator.
		expect(slender).toContain('"Item_Reanimate"');
		expect(ruleOf("Item_Reanimate")).toBe("wave");
	});

	test("are the ones of the sizes a Slender round undoes", () => {
		const slender = body("slender", "static SlenderItem Slender_ItemOf(");
		const sized = [...slender.matchAll(GUARD)].flatMap(
			([, condition = "", answer = ""]) =>
				answer.includes("SlenderItem_Size") ? named(condition) : []
		);
		expect(sized.sort()).toEqual([...CONSUMABLE_MODE_RULES.size].sort());
		expect(body("slender_pure", "SlenderStop Slender_Stops(")).toContain(
			"ghost || proxy || escaped || inRound ? SlenderStop_Size : SlenderStop_None"
		);
		expect(text("Item_InflatableHead")).toBe(
			`${base} Only usable while a round runs, in MvM during a wave. In Slender Fortress only while you wait for the next round, not as a ghost. Not usable in Prop Hunt or Jailbreak.`
		);
	});
});

describe("the text of a consumable", () => {
	test("names the modes its description leaves out", () => {
		expect(text("Item_ThanosSnap", "The Snap.")).toBe(
			`${base} Not usable in MvM, boss modes, Prop Hunt, Deathrun, Slender Fortress, Bowling or Jailbreak.`
		);
		expect(
			text(
				"Item_MapBallot",
				"Not usable in MvM, Attack on Teufort or Dodgeball."
			)
		).toBe(
			`${base} Not usable in boss modes, Prop Hunt, Deathrun, Slender Fortress or Jailbreak.`
		);
		expect(text("Item_Nuke", "This was made to cause destruction.")).toBe(
			`${base} In MvM only usable during a wave. Not usable in boss modes, Prop Hunt, Deathrun, Slender Fortress, Bowling or Jailbreak.`
		);
		expect(text("Item_GrandFinale", "Refused between MvM waves.")).toBe(
			`${base} Not usable in boss modes, Dodgeball, Prop Hunt, Deathrun, Slender Fortress or Jailbreak.`
		);
		expect(text("Item_AbyssBreak")).toBe(
			`${base} Only usable in MvM, during a wave.`
		);
	});

	test("says nothing twice", () => {
		expect(
			text(
				"Item_MoonBoots",
				"Refused in MvM, boss modes, Dodgeball, Prop Hunt, Deathrun, Slender and Jailbreak."
			)
		).toBe(base);
		expect(
			text("Item_MoonBoots", "Refused in MvM, boss modes and Slender.")
		).toBe(
			`${base} Not usable in Dodgeball, Prop Hunt, Deathrun or Jailbreak.`
		);
		expect(text("Item_FireworksShow")).toBe(`${base} Not usable in Jailbreak.`);
		expect(text("Item_GoldenKey")).toBe(`${base} Not usable in Jailbreak.`);
		expect(text("Item_MvMCashPack")).toBe(base);
	});

	test("does not say how to use an item no live server can use", () => {
		expect(text("Item_SSfSS")).toBe(UNUSABLE_EXPLANATION);
		expect(text("Item_JuggernautDisc")).toBe(UNUSABLE_EXPLANATION);
		const sold = deliverableItems().filter((item) =>
			(CONSUMABLE_MODE_RULES.none as readonly string[]).includes(item.function)
		);
		expect(sold).toEqual([]);
	});

	test("the modes it names are the ones the plugin leaves out", () => {
		const normal = body("gamemode", "bool Gamemode_IsNormalMode(");
		for (const part of [
			"Gamemode_IsVSH() || Gamemode_IsFF2() || Gamemode_IsSF2()",
			'!Gamemode_TypeContains("Deathrun")',
			'!Gamemode_TypeContains("Prop Hunt")',
		]) {
			expect(normal).toContain(part);
		}
	});

	test("the items a single mode refuses are the ones of the plugin", () => {
		const naming = (mode: string): string[] =>
			CONSUMABLE_FUNCTIONS.filter((fn) => text(fn).includes(mode)).sort();
		const listed = (file: string, signature: string) =>
			new Set(named(body(file, signature)));
		const pins = listed("bowling_pure", "static bool Bowling_Hurts(");
		// The seven of a kind are asked by the start of their name there.
		expect(naming("Bowling")).toEqual(
			CONSUMABLE_FUNCTIONS.filter(
				(fn) =>
					pins.has(fn) ||
					fn.startsWith("Item_LegendEgg") ||
					fn.startsWith("Item_BeLegend")
			).sort()
		);
		expect(naming("Super Zombie Fortress")).toEqual(
			[...listed("respawn_pure", "bool Respawn_Is(")].sort()
		);
		expect(naming("Class Wars")).toHaveLength(10);
		expect(body("playerboss", "bool PlayerBoss_CheckUsable(")).toContain(
			"Gamemode_ChangesClassMidLife()"
		);
		expect(naming("WarioWare")).toEqual(["Item_ChangeClass"]);
		expect(body("modeclass_pure", "bool ModeClass_Picks(")).toContain(
			'"warioware"'
		);
		for (const fn of ["Item_LuckyRTD", "Item_PocketRTD"]) {
			expect(text(fn)).toContain(
				"Not usable in boss modes, Dodgeball, Prop Hunt, Deathrun or Jailbreak."
			);
		}
		// Dodgeball is a normal mode for these.
		const normal = body("slots_rules", "bool Slots_ModeAllows(");
		expect(normal).toContain(
			"return Gamemode_IsNormalMode() || Gamemode_IsMvM();"
		);
		for (const fn of ["Item_Nuke", "Item_MerasmusEgg", "Item_ThanosSnap"]) {
			expect(text(fn)).not.toContain("Dodgeball");
		}
	});

	test("every item we sell says that Slender Fortress refuses it", () => {
		const refused: readonly string[] = [
			...CONSUMABLE_MODE_RULES.neither,
			...CONSUMABLE_MODE_RULES.wave,
		];
		const silent = deliverableItems().filter(
			(item) =>
				refused.includes(item.function) &&
				!`${item.description} ${text(item.function, item.description)}`.includes(
					"Slender"
				)
		);
		expect(silent).toEqual([]);
	});
});

describe("the text of a worn item", () => {
	test("says where the game shows or plays nothing", () => {
		for (const [type, line] of Object.entries(TYPE_MODE_LINES)) {
			expect(itemExplanation({ type })).toBe(
				`${ITEM_TYPE_EXPLANATIONS[type]} ${line}`
			);
		}
		expect(itemExplanation({ type: "Trail" })).toBe(
			itemTypeExplanation("Trail")
		);
		expect(itemExplanation({ type: "Spaceship" })).toBeNull();
		expect(itemExplanation({ type: "Player Title" })).toBe(TITLE_EXPLANATION);
	});

	test("is what the plugins do", () => {
		const plugin = (file: string) => read(join(PLUGINS, file));
		expect(plugin("titan-effects/roundmusic.sp")).toContain(
			"!TitanSlender_IsRunning()"
		);
		expect(plugin("titan-effects/roundstart.sp")).toContain(
			"Titan_IsMvM() || TitanSlender_IsRunning()"
		);
		expect(plugin("titan-hud/building-titles.sp")).toContain("!Hud_IsSF2()");
		expect(plugin("titan-hud/overhead.sp")).toContain("!Hud_IsSF2()");
		expect(plugin("titan-hud/gravestones.sp")).toContain("|| Hud_IsSF2()");
		expect(read(join(GAME, "server/plugins/pets_tf2/title.sp"))).toContain(
			'StrContains(name, "Slender Fortress", false) == -1'
		);
		expect(plugin("include/titan/loadout-off.inc")).toContain(
			'"slender-fortress"'
		);
	});
});

test("every text fits the 255 bytes the game keeps of it", () => {
	const size = (value: string | null) => Buffer.byteLength(value ?? "");
	const long = [
		...CONSUMABLE_FUNCTIONS.map((fn) => text(fn)),
		...Object.keys(TYPE_MODE_LINES).map((type) => itemExplanation({ type })),
		TITLE_EXPLANATION,
	].filter((value) => size(value) > 255);
	expect(long).toEqual([]);
});

test("an Escape Ticket says how long who is alone with bots waits (#6317)", () => {
	const ticket = (fn: string) =>
		itemExplanation({ type: "Consumable", function: fn, description: "" });
	expect(ticket("Item_EscapeTicket")).toEndWith(
		"Only usable while a round runs. Alone with bots, it works after 60 seconds and the first page."
	);
	expect(ticket("Item_EntryTicket")).toEndWith(
		"Only usable while a round runs."
	);
});
