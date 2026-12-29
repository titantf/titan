/**
 * The boss packs of Slender Fortress on the Game modes page (titantf/titan#2740): which bosses can come with each pack of the vote,
 * read from the profiles the server loads (game/tf/addons/sourcemod/configs/sf2). scripts/game/docs-gen.ts writes and drift-checks
 * the table with the other generated docs.
 *
 * As sf2.smx does it: a boss is picked at random unless its profile says `enable_random_selection` 0, and it brings the bosses of
 * its `companions`. A pack with `autoload` is there on every map, so its bosses are named once, above the table. A pack that is
 * not in the vote is loaded by the config of its own maps, where the map itself calls bosses too: all of its bosses are named.
 * It is left out when none of those maps is in the map cycle (titantf/titan#4646).
 * The same names go to the site search (titantf/titan#2919).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT } from "./plugin-deps";

const SF2 = join(ROOT, "game/tf/addons/sourcemod/configs/sf2");
const HUB = join(ROOT, "game/custom/hub");
const PAGE = "apps/fumadocs/content/docs/servers/game-modes.mdx";
const SITE = "packages/contracts/src/slender-bosses.generated.ts";
export const BOSSES_START =
	"{/* generated:slender-bosses:start — bun run docs:gen (scripts/game/docs-gen-slender.ts); do not edit by hand */}";
export const BOSSES_END = "{/* generated:slender-bosses:end */}";

/** A comment, a quoted word or a brace of a KeyValues file. */
const TOKEN = /\/\/[^\n]*|"([^"]*)"|([{}])/g;
const PACK_WORD = / Pack$/;
/** The line of a map config that loads a pack. */
const LOADS_PACK = /^sf2_boss_profile_pack\s+"([^"]+)"/m;
const CFG = /\.cfg$/;

/** One block of a KeyValues file, keys in lower case. The first of two equal keys counts, as in SourceMod. */
type Block = Map<string, string | Block>;

export function keyValues(source: string): Block {
	const root: Block = new Map();
	const open = [root];
	let key: string | null = null;
	for (const [token, word, brace] of source.matchAll(TOKEN)) {
		if (token.startsWith("//")) {
			continue;
		}
		const block = open.at(-1) ?? root;
		if (brace === "}") {
			open.pop();
		} else if (key === null) {
			key = (word ?? "").toLowerCase();
		} else {
			const value = brace ? new Map() : (word ?? "");
			if (!block.has(key)) {
				block.set(key, value);
			}
			if (typeof value !== "string") {
				open.push(value);
			}
			key = null;
		}
	}
	return root;
}

const words = (block: Block, key: string) => {
	const value = block.get(key);
	return typeof value === "string" ? value : "";
};
const blocks = (block: Block | string | undefined) =>
	block instanceof Map
		? [...block].filter(
				(entry): entry is [string, Block] => entry[1] instanceof Map
			)
		: [];

/** The bosses of a pack folder by their profile name. A file that is all comments is switched off. */
function bossesOf(folder: string): Map<string, Block> {
	const dir = join(SF2, "profiles", "packs", folder);
	return new Map(
		readdirSync(dir)
			.filter((file) => file.endsWith(".cfg"))
			.flatMap((file) =>
				blocks(keyValues(readFileSync(join(dir, file), "utf8")))
			)
	);
}

/** The profile name of every boss in the packs, each once. */
export function packBossIds(): string[] {
	const [, file] = blocks(
		keyValues(readFileSync(join(SF2, "profiles_packs.cfg"), "utf8"))
	)[0] ?? ["", new Map()];
	const packs = blocks(file.get("packs"));
	return [
		...new Set(
			packs.flatMap(([, pack]) => [...bossesOf(words(pack, "file")).keys()])
		),
	];
}

/** The profile names in the groups of `companions`; sf2.smx brings one group, picked at random. */
const companionsOf = (boss: Block) =>
	blocks(boss.get("companions"))
		.map(([, group]) => group.get("bosses"))
		.flatMap((bosses) => (bosses instanceof Map ? [...bosses.values()] : []))
		.filter((id) => typeof id === "string")
		.map((id) => id.toLowerCase());

/** The names of the bosses that can come: the ones picked at random, and those they bring. */
export function namesThatCome(
	pack: Map<string, Block>,
	always: Map<string, Block> = new Map()
): string[] {
	const names = new Set<string>();
	for (const boss of pack.values()) {
		if (words(boss, "enable_random_selection") === "0") {
			continue;
		}
		names.add(words(boss, "name"));
		for (const id of companionsOf(boss)) {
			const helper = pack.get(id) ?? always.get(id);
			if (helper) {
				names.add(words(helper, "name"));
			}
		}
	}
	return [...names].sort((a, b) => a.localeCompare(b, "en"));
}

/** The packs that a map of the Slender Fortress group loads by itself: its config has the start of the map's name. */
function packsOfMaps(): Set<string> {
	const [, cycle] = blocks(
		keyValues(readFileSync(join(HUB, "umc_mapcycle.txt"), "utf8"))
	)[0] ?? ["", new Map()];
	const maps = blocks(cycle.get("slender fortress")).map(([map]) => map);
	const dir = join(HUB, "map-cfg/slender");
	return new Set(
		readdirSync(dir)
			.filter((file) =>
				maps.some((map) => map.startsWith(file.replace(CFG, "")))
			)
			.map(
				(file) => LOADS_PACK.exec(readFileSync(join(dir, file), "utf8"))?.[1]
			)
			.filter((pack) => pack !== undefined)
			.map((pack) => pack.toLowerCase())
	);
}

/**
 * The profile names that sf2.smx never picks by itself: not at random, not on a boxing map and not as a companion, in any pack that
 * a vote or a map loads. Staff, a map or a special round can still call them (titantf/titan#4909).
 */
export function bossesThatStayAway(): string[] {
	const [, file] = blocks(
		keyValues(readFileSync(join(SF2, "profiles_packs.cfg"), "utf8"))
	)[0] ?? ["", new Map()];
	const loaded = packsOfMaps();
	const come = new Set<string>();
	for (const [id, pack] of blocks(file.get("packs"))) {
		const alone =
			words(pack, "autoload") !== "1" && words(pack, "show_in_vote") === "0";
		if (alone && !loaded.has(id)) {
			continue;
		}
		for (const [boss, profile] of bossesOf(words(pack, "file"))) {
			if (
				words(profile, "enable_random_selection") !== "0" ||
				words(profile, "enable_random_selection_boxing") === "1"
			) {
				come.add(boss);
				for (const helper of companionsOf(profile)) {
					come.add(helper);
				}
			}
		}
	}
	return packBossIds().filter((boss) => !come.has(boss));
}

export interface BossPack {
	bosses: string[];
	name: string;
}

/**
 * The bosses of every map, the packs of the vote and the ones of their own maps, in the order of profiles_packs.cfg.
 */
export function bossPacks(): {
	always: string[];
	own: BossPack[];
	voted: BossPack[];
} {
	const [, file] = blocks(
		keyValues(readFileSync(join(SF2, "profiles_packs.cfg"), "utf8"))
	)[0] ?? ["", new Map()];
	const listed = blocks(file.get("packs"));
	const packs = listed.map(([, pack]) => pack);
	const core = new Map(
		packs
			.filter((pack) => words(pack, "autoload") === "1")
			.flatMap((pack) => [...bossesOf(words(pack, "file"))])
	);
	const always = namesThatCome(core);
	const byChoice = packs.filter((pack) => words(pack, "autoload") !== "1");
	const packOf = (pack: Block, bosses: string[]): BossPack => ({
		bosses: bosses.filter((name) => name && !always.includes(name)),
		name: words(pack, "name").replace(PACK_WORD, ""),
	});
	const voted = byChoice
		.filter((pack) => words(pack, "show_in_vote") !== "0")
		.map((pack) =>
			packOf(pack, namesThatCome(bossesOf(words(pack, "file")), core))
		);
	const loaded = packsOfMaps();
	const own = listed
		.filter(
			([id, pack]) =>
				loaded.has(id) &&
				words(pack, "autoload") !== "1" &&
				words(pack, "show_in_vote") === "0"
		)
		.map(([, pack]) => {
			const bosses = [...bossesOf(words(pack, "file")).values()];
			const names = new Set(bosses.map((boss) => words(boss, "name")));
			return packOf(
				pack,
				[...names].sort((a, b) => a.localeCompare(b, "en"))
			);
		})
		.filter(({ bosses }) => bosses.length > 0);
	return { always, own, voted };
}

/** Every boss once with its packs, for the site search (contracts). */
export function renderBossNames(): string {
	const { always, own, voted } = bossPacks();
	const packsOf = new Map(always.map((name) => [name, ["every pack"]]));
	for (const { bosses, name: pack } of [...voted, ...own]) {
		for (const name of bosses) {
			packsOf.set(name, [...(packsOf.get(name) ?? []), pack]);
		}
	}
	const rows = [...packsOf].sort(([a], [b]) => a.localeCompare(b, "en"));
	return [
		"// GENERATED by `bun run docs:gen` (scripts/game/docs-gen-slender.ts) from",
		"// game/tf/addons/sourcemod/configs/sf2. Do not edit by hand.",
		"",
		"/** A boss and the packs that hold it. */",
		"const ROWS = [",
		...rows.map(
			([name, packs]) => `\t${JSON.stringify(`${name} | ${packs.join(", ")}`)},`
		),
		"];",
		"",
		"/** The bosses of Slender Fortress. */",
		"export const SLENDER_BOSSES = ROWS.map((row) => {",
		'\tconst [name = "", packs = ""] = row.split(" | ");',
		"\treturn { name, packs };",
		"});",
		"",
	].join("\n");
}

export function renderBossPacks(): string {
	const { always, own, voted } = bossPacks();
	const table = (packs: BossPack[]) => [
		"| Pack | Its bosses |",
		"| --- | --- |",
		...packs.map(({ bosses, name }) => `| ${name} | ${bosses.join(", ")} |`),
	];
	const list = new Intl.ListFormat("en-GB", { type: "conjunction" });
	return [
		BOSSES_START,
		"",
		`${list.format(always)} can come with every pack. These packs are in the vote:`,
		"",
		...table(voted),
		"",
		"These packs are not in the vote. Some maps load one of them as their own:",
		"",
		...table(own),
		"",
		BOSSES_END,
	].join("\n");
}

/** The Game modes page and the list of the site search with today's packs, by repo-relative path. */
export function slenderPages(): [string, string][] {
	const page = readFileSync(join(ROOT, PAGE), "utf8");
	const start = page.indexOf(BOSSES_START);
	const end = page.indexOf(BOSSES_END);
	if (start === -1 || end < start) {
		throw new Error(
			`${PAGE}: the generated:slender-bosses markers are missing`
		);
	}
	return [
		[SITE, renderBossNames()],
		[
			PAGE,
			page.slice(0, start) +
				renderBossPacks() +
				page.slice(end + BOSSES_END.length),
		],
	];
}
