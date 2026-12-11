/**
 * Taunt menu table generator: `bun run game:taunts <Team Fortress 2/tf folder>`
 * (or set `TF2_DIR`). Reads the game's item schema and English names and
 * writes `titan-cosmetics/taunt_data.sp`, the list behind `!taunt`.
 *
 * Run it after every TF2 update that adds taunts, then compile and commit.
 * `--check` writes nothing and exits 1 when the committed table is out of date.
 *
 * What counts as a taunt: every item of the schema whose loadout slot is
 * `taunt` (after its prefabs are applied). A taunt usable by one class shows
 * only to that class, every other one shows to everybody.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KeyValues } from "./keyvalues";
import { kvBlock, kvString, mergeKeyValues, parseKeyValues } from "./keyvalues";

/** TFClassType numbers, in the order the game lists the classes. */
export const TF_CLASSES = [
	{ id: 1, key: "scout", label: "Scout" },
	{ id: 3, key: "soldier", label: "Soldier" },
	{ id: 7, key: "pyro", label: "Pyro" },
	{ id: 4, key: "demoman", label: "Demoman" },
	{ id: 6, key: "heavy", label: "Heavy" },
	{ id: 9, key: "engineer", label: "Engineer" },
	{ id: 5, key: "medic", label: "Medic" },
	{ id: 2, key: "sniper", label: "Sniper" },
	{ id: 8, key: "spy", label: "Spy" },
] as const;

const ALL_CLASSES = 0;
const NAME_PREFIX = "Taunt: ";
const NEW_PREFIX = "NEW | ";
/** `item_name` holds a localisation token with a leading `#`. */
const TOKEN_MARK = /^#/u;
const PREFAB_DEPTH_LIMIT = 16;
const IDS_PER_LINE = 10;

export const TAUNT_DATA_PATH =
	"game/tf/addons/sourcemod/scripting/titan-cosmetics/taunt_data.sp";

export interface Taunt {
	/** TFClassType that may use it, 0 for every class. */
	classId: number;
	/** Item definition index. */
	id: number;
	/** English name without the "Taunt: " prefix. */
	name: string;
	/** `first_sale_date` of the schema (`2026/09/25`), empty when it has none. */
	released: string;
}

/** An item definition with its prefabs applied, the item's own keys winning. */
export function resolvePrefabs(
	item: KeyValues,
	prefabs: KeyValues,
	depth = 0
): KeyValues {
	const names = kvString(item, "prefab");
	if (!names || depth >= PREFAB_DEPTH_LIMIT) {
		return item;
	}
	let resolved: KeyValues = {};
	for (const name of names.split(" ").filter(Boolean)) {
		const prefab = prefabs[name];
		if (typeof prefab === "object") {
			resolved = mergeKeyValues(
				resolved,
				resolvePrefabs(prefab, prefabs, depth + 1)
			);
		}
	}
	return mergeKeyValues(resolved, item);
}

/** English text of a `#Token`, looked up without regard to case. */
export function englishTokens(english: KeyValues): Map<string, string> {
	const tokens = new Map<string, string>();
	for (const [key, value] of Object.entries(
		kvBlock(kvBlock(english, "lang"), "Tokens")
	)) {
		if (typeof value === "string" && !key.startsWith("[english]")) {
			tokens.set(key.toLowerCase(), value);
		}
	}
	return tokens;
}

function tauntClass(item: KeyValues, id: number): number {
	const used = Object.entries(kvBlock(item, "used_by_classes"))
		.filter(([, on]) => on === "1")
		.map(([key]) => key.toLowerCase());
	if (used.length === 0 || used.length === TF_CLASSES.length) {
		return ALL_CLASSES;
	}
	const only = TF_CLASSES.find((cls) => cls.key === used[0]);
	if (used.length !== 1 || !only) {
		// The menu table holds one class or all of them. Stop here, so a taunt
		// for some classes is never shown to the wrong ones without notice.
		throw new Error(`taunt ${id}: unsupported class list (${used.join(", ")})`);
	}
	return only.id;
}

/**
 * Every taunt of the schema, in menu order: the classes as the game lists
 * them, then the taunts for every class, newest (highest index) first in each.
 */
export function collectTaunts(
	itemsGame: KeyValues,
	tokens: Map<string, string>
): Taunt[] {
	const root = kvBlock(itemsGame, "items_game");
	const prefabs = kvBlock(root, "prefabs");
	const taunts: Taunt[] = [];
	for (const [key, raw] of Object.entries(kvBlock(root, "items"))) {
		const id = Number(key);
		if (typeof raw !== "object" || !Number.isInteger(id)) {
			continue;
		}
		const item = resolvePrefabs(raw, prefabs);
		if (kvString(item, "item_slot") !== "taunt") {
			continue;
		}
		const token = kvString(item, "item_name") ?? "";
		const english = tokens.get(token.replace(TOKEN_MARK, "").toLowerCase());
		if (!english) {
			throw new Error(`taunt ${id}: no English name for ${token || "(none)"}`);
		}
		taunts.push({
			classId: tauntClass(item, id),
			id,
			name: english.startsWith(NAME_PREFIX)
				? english.slice(NAME_PREFIX.length)
				: english,
			released: kvString(item, "first_sale_date") ?? "",
		});
	}
	const groupOrder = [...TF_CLASSES.map((cls) => cls.id), ALL_CLASSES];
	return taunts.sort(
		(a, b) =>
			groupOrder.indexOf(a.classId) - groupOrder.indexOf(b.classId) ||
			b.id - a.id
	);
}

/** Menu label: "NEW | " for the newest release, " [Class]" for class taunts. */
export function tauntLabel(taunt: Taunt, newestRelease: string): string {
	const cls = TF_CLASSES.find((entry) => entry.id === taunt.classId);
	const isNew = newestRelease !== "" && taunt.released === newestRelease;
	return `${isNew ? NEW_PREFIX : ""}${taunt.name}${cls ? ` [${cls.label}]` : ""}`;
}

function numberRows(values: number[]): string {
	const rows: string[] = [];
	for (let at = 0; at < values.length; at += IDS_PER_LINE) {
		rows.push(`\t${values.slice(at, at + IDS_PER_LINE).join(", ")}`);
	}
	return rows.join(",\n");
}

const spString = (text: string) =>
	`"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/** The whole `taunt_data.sp`: three tables with one entry per taunt. */
export function renderTauntData(taunts: Taunt[]): string {
	// Dates are `YYYY/MM/DD`, so the greatest string is the newest release.
	const newest = taunts.reduce(
		// biome-ignore lint/complexity/useMathMinMax: these are date strings; Math.max would turn them into NaN
		(max, taunt) => (taunt.released > max ? taunt.released : max),
		""
	);
	return `// titan-cosmetics: taunt menu entries, one per taunt of the game's item schema:
// item definition index, TFClassType (0 = every class), label. Grouped by
// class, newest first; "NEW" marks the newest release (${newest || "none"}).
//
// GENERATED by \`bun run game:taunts <Team Fortress 2/tf folder>\`
// (scripts/game/gen-taunts.ts). Do not edit by hand: run it again after a
// TF2 update that adds taunts.

int g_iTauntIds[] =
{
${numberRows(taunts.map((taunt) => taunt.id))}
};

int g_iTauntClasses[] =
{
${numberRows(taunts.map((taunt) => taunt.classId))}
};

char g_sTauntNames[][] =
{
${taunts.map((taunt) => `\t${spString(tauntLabel(taunt, newest))}`).join(",\n")}
};
`;
}

/** `tf_english.txt` is UTF-16 LE with a byte order mark, older copies UTF-8. */
export function readGameText(path: string): string {
	const bytes = readFileSync(path);
	const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
	return new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(bytes);
}

/** The table for the game files under `tfDir` (the `tf` folder of TF2). */
export function generateTauntData(tfDir: string): {
	taunts: Taunt[];
	text: string;
} {
	const itemsGame = join(tfDir, "scripts/items/items_game.txt");
	const english = join(tfDir, "resource/tf_english.txt");
	for (const path of [itemsGame, english]) {
		if (!existsSync(path)) {
			throw new Error(`not found: ${path}`);
		}
	}
	const taunts = collectTaunts(
		parseKeyValues(readGameText(itemsGame)),
		englishTokens(parseKeyValues(readGameText(english)))
	);
	if (taunts.length === 0) {
		throw new Error("the item schema holds no taunts");
	}
	return { taunts, text: renderTauntData(taunts) };
}

function main(): void {
	const args = process.argv.slice(2);
	const check = args.includes("--check");
	const tfDir =
		args.find((arg) => !arg.startsWith("--")) ?? process.env.TF2_DIR;
	if (!tfDir) {
		console.error(
			"usage: bun run game:taunts <path to Team Fortress 2/tf> [--check]"
		);
		process.exit(2);
	}
	const { taunts, text } = generateTauntData(tfDir);
	const target = join(import.meta.dir, "..", "..", TAUNT_DATA_PATH);
	const current = existsSync(target) ? readFileSync(target, "utf8") : "";
	if (current === text) {
		console.log(`taunt menu is up to date (${taunts.length} taunts)`);
		return;
	}
	if (check) {
		console.error(
			`taunt menu is out of date (the game has ${taunts.length} taunts): run bun run game:taunts`
		);
		process.exit(1);
	}
	writeFileSync(target, text);
	console.log(`wrote ${TAUNT_DATA_PATH} (${taunts.length} taunts)`);
}

if (import.meta.main) {
	main();
}
