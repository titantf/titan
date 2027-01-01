// Generates game/tf/addons/sourcemod/scripting/titan-merchants/lines.sp from
// the merchants of @hype/contracts (merchants.json, merchant-handler.json): the
// names, looks and lines of the three merchants titan-merchants puts on a map
// (titantf/titan#340). Only lines the plugin says are in it.
//   bun run game:gen-merchants            (write)
//   bun run game:gen-merchants --check    (fail when the file is stale)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
	MERCHANT_SECRET_CHANCE,
	type Merchant,
	type MerchantLines,
	type MerchantTeam,
	merchantById,
} from "../../packages/contracts/src/merchants";

const ROOT = join(import.meta.dir, "..", "..");
export const MERCHANT_LINES_SP = join(
	ROOT,
	"game/tf/addons/sourcemod/scripting/titan-merchants/lines.sp"
);

/** The merchants in the game, with the name of what they sell. */
const IN_GAME = [
	{ merchant: merchantById("quartermaster"), sign: "Supply Store" },
	{ merchant: merchantById("broker"), sign: "Market" },
	{ merchant: merchantById("handler"), sign: "Contracts" },
] as const;

const event = (name: string) => (lines: MerchantLines) =>
	lines.onScreen[name] ?? [];

/** The key of Say_<name> in a merchant's `sounds`: PlayerNear is playerNear. */
const soundKey = (say: string) => say.charAt(0).toLowerCase() + say.slice(1);

/** Say_<name> of the plugin and the lines behind it. */
export const SAYS: readonly (readonly [
	string,
	(lines: MerchantLines) => readonly string[],
])[] = [
	["Greeting", (lines) => lines.greeting],
	["Secret", (lines) => lines.secret],
	["Click", (lines) => lines.interaction.click],
	["Hover", (lines) => lines.interaction.hover],
	["Hidden", (lines) => lines.interaction.hidden],
	["HiddenUndo", (lines) => lines.interaction.hiddenUndo],
	["PlayerNear", event("playerNear")],
	["RoundStart", event("roundStart")],
	["RoundWin", event("roundWin")],
	["RoundLose", event("roundLose")],
	["SupplyDrop", event("supplyDrop")],
];

const quote = (s: string) =>
	`"${s.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

const texts = (name: string, values: readonly string[]) => [
	`stock const char ${name}[][] =`,
	"{",
	...values.map((v) => `\t${quote(v)},`),
	"};",
	"",
];

const table = (name: string, rows: readonly (readonly number[])[]) => [
	`stock const int ${name}[MERCHANT_COUNT][Say_Count] =`,
	"{",
	...rows.map((row) => `\t{ ${row.join(", ")} },`),
	"};",
	"",
];

/**
 * The models of what they wear, by the defindexes in `items` of their looks
 * (model_player in TF2's items_game.txt). The first is always a hat.
 */
export const CLOTHES: Readonly<Record<number, string>> = {
	// Fancy Fedora
	55: "player/items/spy/spy_hat",
	// Texas Ten Gallon
	94: "player/items/engineer/engineer_cowboy_hat",
	// Professional's Panama
	109: "player/items/sniper/straw_hat",
	// The Made Man
	462: "player/items/spy/spy_rose",
	// The Pencil Pusher
	605: "player/items/engineer/heavy_thinker",
	// The Builder's Blueprints
	606: "player/items/engineer/fwk_engineer_blueprints",
	// The Outback Intellectual
	645: "player/items/sniper/xms_sniper_sweater_vest",
	// The Sneaky Spats of Sneaking
	763: "player/items/spy/spy_spats",
	// The Blood Banker
	30132: "workshop/player/items/spy/jul13_blood_banker/jul13_blood_banker",
	// The Archer's Groundings
	30371:
		"workshop/player/items/sniper/sbox2014_archers_groundings/sbox2014_archers_groundings",
	// The Egghead's Overalls
	30408:
		"workshop/player/items/engineer/short2014_engineer_nerd_shirt/short2014_engineer_nerd_shirt",
	// The Lonesome Loafers
	30409:
		"workshop/player/items/engineer/short2014_engineer_nerd_feet/short2014_engineer_nerd_feet",
	// The Scoper's Smoke
	30423:
		"workshop/player/items/sniper/short2014_scopers_smoke/short2014_scopers_smoke",
	// The Triggerman's Tacticals
	30424:
		"workshop/player/items/sniper/short2014_sniper_cargo_pants/short2014_sniper_cargo_pants",
};

/** m_nBody of a class with its own hat hidden; a Spy has none to hide. */
const BARE: Partial<Record<Merchant["class"], number>> = {
	engineer: 1,
	sniper: 2,
};

/** The models he wears: every item of his look that is not his weapon. */
export function clothesOf({ id, look }: Merchant): string[] {
	const weapons = [look.weapon, look.egg.weapon];
	return [...look.items, ...(look.egg.items ?? [])]
		.filter((item) => !weapons.includes(item))
		.map((item) => {
			const model = CLOTHES[item];
			if (!model) {
				throw new Error(`${id} wears ${item}: add its model to CLOTHES`);
			}
			return `models/${model}.mdl`;
		});
}

const skin = (team: MerchantTeam) => (team === "blu" ? 1 : 0);

/** Every merchant's texts of each kind as one list, with where each kind starts and how many it has. */
function flatten(
	list: readonly Merchant[],
	pick: (merchant: Merchant, say: number) => readonly string[]
) {
	const flat: string[] = [];
	const first: number[][] = [];
	const count: number[][] = [];
	for (const merchant of list) {
		const said = SAYS.map((_, say) => pick(merchant, say));
		count.push(said.map((some) => some.length));
		first.push(
			said.map((some) => {
				flat.push(...some);
				return flat.length - some.length;
			})
		);
	}
	return { count, first, flat };
}

export function renderMerchantLines(): string {
	const list: Merchant[] = IN_GAME.map((entry) => entry.merchant);
	const { count, first, flat } = flatten(
		list,
		({ lines }, say) => SAYS[say]?.[1](lines) ?? []
	);
	const voices = flatten(
		list,
		({ sounds }, say) => sounds?.[soundKey(SAYS[say]?.[0] ?? "")] ?? []
	);
	const clothes = list.map(clothesOf);
	return [
		"// Generated by scripts/game/merchant-lines-sp.ts from merchants.json and",
		"// merchant-handler.json of @hype/contracts. Do not edit: change the JSON and run",
		"// `bun run game:gen-merchants`.",
		"",
		`#define MERCHANT_COUNT ${list.length}`,
		"",
		"/** What a merchant can say, the second index of g_iMerchantFirst and g_iMerchantLines. */",
		"enum",
		"{",
		...SAYS.map(([name], i) => `\tSay_${name}${i === 0 ? " = 0" : ""},`),
		"\tSay_Count",
		"};",
		"",
		...texts(
			"g_sMerchantName",
			list.map((m) => m.name)
		),
		...texts(
			"g_sMerchantClass",
			list.map((m) => m.class)
		),
		...texts(
			"g_sMerchantPage",
			list.map((m) => m.page)
		),
		...texts(
			"g_sMerchantSign",
			IN_GAME.map((entry) => entry.sign)
		),
		"// The weapon slot in his hands and his skin (0 RED, 1 BLU): as he is, and with his easter egg on.",
		...texts(
			"g_sMerchantHeld",
			list.map((m) => m.look.held)
		),
		...texts(
			"g_sMerchantEggHeld",
			list.map((m) => m.look.egg.held ?? m.look.held)
		),
		"stock const int g_iMerchantSkin[MERCHANT_COUNT][2] =",
		"{",
		...list.map(
			({ look }) =>
				`\t{ ${skin(look.team)}, ${skin(look.egg.team ?? look.team)} },`
		),
		"};",
		"",
		"// What he wears (`items` of his look): his first piece in g_sMerchantClothes, which is his hat,",
		"// and how many there are.",
		"stock const int g_iMerchantClothes[MERCHANT_COUNT][2] =",
		"{",
		...clothes.map(
			(worn, who) =>
				`\t{ ${clothes.slice(0, who).flat().length}, ${worn.length} },`
		),
		"};",
		"",
		"/** m_nBody of his class with its own hat hidden, 0 when it has none. */",
		"stock const int g_iMerchantBare[MERCHANT_COUNT] =",
		"{",
		...list.map((m) => `\t${BARE[m.class] ?? 0},`),
		"};",
		"",
		...texts("g_sMerchantClothes", clothes.flat()),
		"/** How often a line of his is a secret one instead. */",
		"stock const float g_flMerchantSecret[MERCHANT_COUNT] =",
		"{",
		...list.map(
			(m) => `\t${(m.lines.secretChance ?? MERCHANT_SECRET_CHANCE).toFixed(3)},`
		),
		"};",
		"",
		"/** His first line of each kind in g_sMerchantLine. */",
		...table("g_iMerchantFirst", first),
		"/** And how many there are. */",
		...table("g_iMerchantLines", count),
		...texts("g_sMerchantLine", flat),
		"/** His first voice line of each kind in g_sMerchantVoice. */",
		...table("g_iMerchantVoiceFirst", voices.first),
		"/** And how many there are, 0 for none. */",
		...table("g_iMerchantVoices", voices.count),
		"// Soundscripts of TF2 itself.",
		...texts("g_sMerchantVoice", voices.flat),
	].join("\n");
}

if (import.meta.main) {
	const want = renderMerchantLines();
	if (process.argv.includes("--check")) {
		let have = "";
		try {
			have = readFileSync(MERCHANT_LINES_SP, "utf8").replaceAll("\r\n", "\n");
		} catch {
			have = "";
		}
		if (have !== want) {
			console.error(
				`${MERCHANT_LINES_SP} is out of date: run bun run game:gen-merchants`
			);
			process.exit(1);
		}
	} else {
		writeFileSync(MERCHANT_LINES_SP, want);
	}
}
