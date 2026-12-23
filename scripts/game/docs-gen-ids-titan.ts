/**
 * Supported-ID pages of titan's own IDs (scripts/game/docs-gen-ids.ts): item
 * kinds and functions, taunts, loadout slots, contract objectives, game modes
 * and the smaller lists of the game contract.
 */
import {
	ITEM_FUNCTION_FORMATS,
	ITEM_KIND_GROUP_LABEL,
	ITEM_KINDS,
} from "../../packages/contracts/src/staff-item-kinds";
import {
	CLASS_CONTRACT_TIERS,
	CONTRACT_CATEGORIES,
} from "../../packages/game-contract/src/domains/challenges-contracts";
import { LOADOUT_SLOTS } from "../../packages/game-contract/src/domains/items-slots";
import { TF_CLASS_BY_INDEX } from "../../packages/game-contract/src/domains/maps";
import { REPORT_CATEGORIES } from "../../packages/game-contract/src/domains/players-chat";
import {
	SKIN_MODELS_FREE,
	SKIN_MODELS_PLUS,
} from "../../packages/game-contract/src/domains/presentation-gamemodes/cosmetic-options";
import { LOST_TRAIL_POINTS } from "../../packages/game-contract/src/domains/presentation-gamemodes/lost-trail-options";
import { PLUS_TRAIL_TYPES } from "../../packages/game-contract/src/domains/presentation-gamemodes/plus";
import {
	HOLIDAYS,
	SEASONAL_BOSSES,
} from "../../packages/game-contract/src/domains/presentation-gamemodes/seasonal";
import { SIDEQUEST_KINDS } from "../../packages/game-contract/src/domains/quests-law-sidequests";
import { CHEAT_CODES } from "../../packages/game-contract/src/domains/store/cheat-codes";
import {
	CONSUMABLE_FUNCTIONS,
	CONSUMABLE_SLOT_IDS,
	SERVER_SIDE_CONSUMABLES,
} from "../../packages/game-contract/src/domains/store/consumables";
import {
	CODE_OBJECTIVES,
	MAP_OBJECTIVES,
} from "../../packages/game-contract/src/law/objectives";
import { LAW_AMOUNT_CODES } from "../../packages/game-contract/src/law/vocabulary";
import {
	jsdocOf,
	LAW_CODES_PATH,
	readLawCodes,
	zipArrays,
} from "./docs-gen-ids-data";
import {
	code,
	codes,
	idLink,
	type Page,
	prose,
	table,
	text,
} from "./docs-gen-ids-mdx";
import { cleanName } from "./docs-gen-ids-tf2";
import { TAUNT_DATA_PATH, TF_CLASSES } from "./gen-taunts";
import { MODES_DIR, readGameModes } from "./modes-ini";
import { ROOT } from "./plugin-deps";

const CONTRACT = "packages/game-contract/src/domains";
const LOADOUT_TS = `${CONTRACT}/items-slots.ts`;
const CONSUMABLES_TS = `${CONTRACT}/store/consumables.ts`;
const CHEATS_TS = `${CONTRACT}/store/cheat-codes.ts`;
const CONTRACTS_TS = `${CONTRACT}/challenges-contracts.ts`;

const doc = (path: string, name: string) => prose(jsdocOf(path, name));

/* ---------------------------------- items ---------------------------------- */

function tauntRows(): string[][] {
	const ids = zipArrays(TAUNT_DATA_PATH, "g_iTauntIds", "g_iTauntClasses");
	const names = zipArrays(TAUNT_DATA_PATH, "g_iTauntIds", "g_sTauntNames");
	const classLabel = (n: string) =>
		TF_CLASSES.find((c) => c.id === Number(n))?.label ?? "Every class";
	return ids.map(([id, cls], i) => [
		id,
		text(cleanName(names[i]?.[1] ?? "")),
		classLabel(cls),
	]);
}

export function itemsPage(): Page {
	const serverSide = new Set<string>(SERVER_SIDE_CONSUMABLES);
	const kinds = ITEM_KINDS.map((k) => {
		const format = ITEM_FUNCTION_FORMATS[k.input];
		return [
			code(k.id),
			text(k.label),
			ITEM_KIND_GROUP_LABEL[k.group],
			codes(k.types),
			format ? code(format.source) : "one of the lists below",
			text(k.hint),
		];
	});
	return {
		body: [
			"Store items carry a **type** and a **function**. The function tells the game plugins and the API what the item does: the format depends on the item kind, and some kinds take one name of a fixed list. Items themselves are rows of the store catalogue (their ID is the catalogue item ID), not a fixed list in the code.",
			"## Item kinds",
			"The kinds of the staff Item Editor, with the item types of each kind and the function format the API accepts for it.",
			table(
				"item kinds",
				[
					"Kind",
					"Label",
					"Group",
					"Item types",
					"Function",
					"What the game does",
				],
				kinds
			),
			"## Consumable functions",
			`${doc(CONSUMABLES_TS, "CONSUMABLE_FUNCTIONS")} **Runs** says whether the whole effect happens on the API (never refunded as undelivered) or in the game plugin.`,
			table(
				"consumable functions",
				["Function", "Runs"],
				CONSUMABLE_FUNCTIONS.map((f) => [
					code(f),
					serverSide.has(f) ? "API" : "game plugin",
				])
			),
			"## Consumable slots",
			doc(CONSUMABLES_TS, "CONSUMABLE_SLOT_IDS"),
			table(
				"consumable slots",
				["`sm_c` slot", "Loadout ID"],
				CONSUMABLE_SLOT_IDS.map((id, i) => [String(i + 1), String(id)])
			),
			"## Cheat codes",
			doc(CHEATS_TS, "CHEAT_CODES"),
			table(
				"cheat codes",
				["Key", "Name", "Kind", "Seconds per unit", "Effect"],
				CHEAT_CODES.map((c) => [
					code(c.key),
					text(c.name),
					c.kind,
					String(c.seconds),
					text(c.description),
				])
			),
			"## Loadout slots",
			doc(LOADOUT_TS, "LOADOUT_SLOTS"),
			table(
				"loadout slots",
				["Key", "Loadout ID", "Label", "Item type contains"],
				Object.entries(LOADOUT_SLOTS).map(([key, s]) => [
					code(key),
					String(s.id),
					text(s.label),
					text(s.category),
				])
			),
			"## Taunts",
			"TF2 item definition indexes of every taunt that the taunt menu (`!taunt`) offers, read from the game's item schema. A taunt of one class shows only to that class.",
			table("taunts", ["Item ID", "Taunt", "Class"], tauntRows()),
		],
		description:
			"Item kinds and function formats, consumable and cheat-code functions, loadout slots and taunt item IDs.",
		slug: "items",
		title: "Items",
	};
}

/* -------------------------------- contracts -------------------------------- */

export function contractsPage(): Page {
	const { codes: lawCodes, marks } = readLawCodes();
	const { sets } = readGameModes(ROOT);
	const amount = new Set<string>(LAW_AMOUNT_CODES);
	const setsOf = (c: string) =>
		Object.keys(sets)
			.filter((s) => sets[s]?.includes(c))
			.join(", ");
	const mark = (c: string) =>
		marks.get(c) === "dead" ? "never fires (legacy left it unused)" : "";
	const lawRows = lawCodes.map((c) => [
		code(c),
		amount.has(c) ? "amount" : "count",
		setsOf(c),
		codes(CODE_OBJECTIVES[c] ?? []),
		mark(c),
	]);
	return {
		body: [
			"## Categories",
			doc(CONTRACTS_TS, "CONTRACT_CATEGORIES"),
			table(
				"contract categories",
				["Category"],
				CONTRACT_CATEGORIES.map((c) => [code(c)])
			),
			"## Class contract ranks",
			doc(CONTRACTS_TS, "CLASS_CONTRACT_TIERS"),
			table(
				"class contract ranks",
				["Rank", "Order"],
				CLASS_CONTRACT_TIERS.map((t, i) => [code(t), String(i + 1)])
			),
			"## Objective codes",
			`The law codes a contract, quest or challenge task counts (its \`module\`), as the plugins fire them (\`${LAW_CODES_PATH}\`). **Points** is \`count\` for occurrences and \`amount\` for damage, healing, distance, money and the like. **Group** is the named set of \`${MODES_DIR}/_sets.ini\` a game mode tracks it with. **Map objective** limits the code to maps played for that objective. Game modes add codes of their own: see ${idLink("Game modes", "modes")}.`,
			table(
				"objective codes",
				["Code", "Points", "Group", "Map objective", "Note"],
				lawRows
			),
			"## Map objectives",
			"What the server reads a map as being played for, sent with the mission pool request so a task that cannot happen on the map is never offered.",
			table(
				"map objectives",
				["Objective", "Codes that need it"],
				MAP_OBJECTIVES.map((o) => [
					code(o),
					codes(
						Object.keys(CODE_OBJECTIVES).filter((c) =>
							(CODE_OBJECTIVES[c] as readonly string[]).includes(o)
						)
					),
				])
			),
			"## Side quests",
			"Side quest kinds of team missions, as `sm_sidequest <kind>` takes them (staff) and the API records them.",
			table(
				"side quests",
				["Kind"],
				SIDEQUEST_KINDS.map((k) => [code(k)])
			),
		],
		description:
			"Contract categories and ranks, every objective code a task can count, map objectives and side quest kinds.",
		slug: "contracts",
		title: "Contracts and objectives",
	};
}

/* ---------------------------------- modes ---------------------------------- */

export function modesPage(): Page {
	const { modes } = readGameModes(ROOT);
	const objectives = modes.flatMap((m) =>
		m.objectives.map((o) => [
			code(o.code),
			text(m.name),
			text(o.label),
			o.class,
			o.player ? "yes" : "no",
			text(o.description),
		])
	);
	return {
		body: [
			`Game modes the plugins detect, one file each in \`${MODES_DIR}\`. The ID is the file name. A mode is detected by a loaded plugin, a map name prefix or the server type, and tracks the objective groups listed (see ${idLink("Contracts and objectives", "contracts", "#objective-codes")}).`,
			table(
				"game modes",
				["ID", "Name", "Plugins", "Map prefixes", "Server types", "Groups"],
				modes.map((m) => [
					code(m.id),
					text(m.name),
					codes(m.plugins),
					codes(m.maps),
					codes(m.servertypes),
					m.sets.join(", "),
				])
			),
			"## Mode objective codes",
			"Objective codes a game mode adds on top of the standard ones. **Players** says whether players may use the code in their own jobs.",
			table(
				"mode objectives",
				["Code", "Mode", "Label", "Points", "Players", "Description"],
				objectives
			),
		],
		description:
			"Every game mode Titan detects, with how it is detected, and the objective codes each mode adds.",
		slug: "modes",
		title: "Game modes",
	};
}

/* ---------------------------------- more ----------------------------------- */

const GAMEMODES = `${CONTRACT}/presentation-gamemodes`;

export function morePage(): Page {
	const list = (
		what: string,
		values: readonly (string | number)[],
		first = 0
	) =>
		table(
			what,
			["Value", "ID"],
			values.map((v, i) => [code(String(v)), String(i + first)])
		);
	return {
		body: [
			"Smaller ID lists that events, menus and commands accept.",
			"## TF2 classes",
			doc(`${CONTRACT}/maps.ts`, "TF_CLASS_BY_INDEX"),
			list("TF2 classes", TF_CLASS_BY_INDEX, 1),
			"## Holidays",
			doc(`${GAMEMODES}/seasonal.ts`, "HOLIDAYS"),
			list("holidays", HOLIDAYS),
			"## Seasonal bosses",
			doc(`${GAMEMODES}/seasonal.ts`, "SEASONAL_BOSSES"),
			list("seasonal bosses", SEASONAL_BOSSES, 1),
			"## Lost-trail points",
			doc(`${GAMEMODES}/lost-trail-options.ts`, "LOST_TRAIL_POINTS"),
			list("lost-trail points", LOST_TRAIL_POINTS),
			"## Trail types",
			doc(`${GAMEMODES}/plus.ts`, "PLUS_TRAIL_TYPES"),
			table(
				"trail types",
				["Type"],
				PLUS_TRAIL_TYPES.map((t) => [String(t)])
			),
			"## Report categories",
			doc(`${CONTRACT}/players-chat.ts`, "REPORT_CATEGORIES"),
			list("report categories", REPORT_CATEGORIES),
			"## Skin models",
			`${doc(`${GAMEMODES}/cosmetic-options.ts`, "SKIN_MODELS_FREE")} ${doc(`${GAMEMODES}/cosmetic-options.ts`, "SKIN_MODELS_PLUS")}`,
			table(
				"skin models",
				["Model", "Who"],
				[
					...SKIN_MODELS_FREE.map((m) => [code(m), "everyone"]),
					...SKIN_MODELS_PLUS.map((m) => [code(m), "Titan+"]),
				]
			),
		],
		description:
			"TF2 classes, holidays, seasonal bosses, lost-trail points, trail types, report categories and skin models.",
		slug: "more",
		title: "More IDs",
	};
}
