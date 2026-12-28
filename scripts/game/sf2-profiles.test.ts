// Slender Fortress boss profiles (titantf/titan#43): the numbered lists sf2.smx reads ("download", "mat_download",
// "mod_download", "mod_precache", the "paths" of a sound). The plugin reads "1", "2", ... and stops at the first gap, and a
// repeated number hides the later entry, so a list must be numbered 1..n. mat_download names a material without
// extension (the plugin adds .vtf and .vmt), and a download names whole files (".dx80" alone is not one).
// A file of a pack is one boss, by its outer name, and a helper (the "bosses" of "companions") must be in the same pack or in core
// (titantf/titan#2272, #2273). An overlay is a path under materials/
// without extension, and players must get its file (#3488). The names of the
// settings: sf2-profile-keys.test.ts.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SF2 = join(ROOT, "game/tf/addons/sourcemod/configs/sf2");

const ENTRY = /^\s*"(\d+)"\s+"([^"]*)"/;
const NAME = /^\s*"([^"]+)"\s*(?:\/\/.*)?$/;
const COMMENT_LINE = /^\s*\/\/.*$/;
const LISTS = new Set([
	"download",
	"mat_download",
	"mod_download",
	"mod_precache",
	"paths",
]);
const MATERIAL_EXT = /\.(?:vmt|vtf)$/i;
const OVERLAYS = new Set(["overlay_player_death", "overlay_jumpscare"]);
const DEATH_CAM = /^\s*"death_cam"\s+"1"/m;
const DEATH_CAM_PICTURE = /^\s*"death_cam_overlay"\s+"1"/m;
/** The overlay of the core Slender Man and Slendyclaws: a material that comes with TF2. */
const TF2_OVERLAYS = new Set(["effects/tvscreen_noise001a"]);
const BARE_VTX = /\.dx[89]0$/i;
const PACKS = join(SF2, "profiles", "packs");
/** The boss of a file, and the `type` right below it: the first lines of settings before any inner block. */
const BOSS = /^\s*"([^"]+)"\s*\{([^{}]*)/;
const TYPE = /^\s*"type"\s+"\d"/im;
const PACK_FILE = /^\s*"file"\s+"([^"]+)"/gm;
/** A pack of profiles_packs.cfg: its settings, without inner blocks. */
const PACK = /\{([^{}]*)\}/g;
const IN_VOTE = /"show_in_vote"\s+"1"/;
const NEVER_PICKED = /"enable_random_selection"\s+"0"/;
const COMMENT_LINES = /^\s*\/\/.*$/gm;
/** The configs of the slender_ maps, and the pack one of them picks (an empty default: the core pack only, #3447). */
const MAPS = join(ROOT, "game/custom/hub/map-cfg/slender");
const OWN_PACK =
	/^\s*sf2_boss_profile_pack(?:_default(?!\s+""))?\s+"([^"]*)"/gm;
/** A pack of profiles_packs.cfg by its key, with its settings. */
const NAMED_PACK = /"([^"]+)"\s*\{([^{}]*)\}/g;
const SHOWN_NAME = /"name"\s+"([^"]+)"/;

interface List {
	entries: { n: number; value: string }[];
	file: string;
	line: number;
	name: string;
}

/** The innermost `"name" { "1" "..." }` blocks of a profile file. */
function lists(file: string): List[] {
	const lines = readFileSync(file, "utf8").replaceAll("\r\n", "\n").split("\n");
	const found: List[] = [];
	const stack: List[] = [];
	let name = "";
	for (const [i, raw] of lines.entries()) {
		const text = raw.replace(COMMENT_LINE, "");
		const trimmed = text.trim();
		if (trimmed === "{") {
			stack.push({
				entries: [],
				file: relative(SF2, file),
				line: i + 1,
				name: name.toLowerCase(),
			});
		} else if (trimmed === "}") {
			const list = stack.pop();
			if (list && list.entries.length > 0) {
				found.push(list);
			}
		} else {
			const entry = text.match(ENTRY);
			const top = stack.at(-1);
			if (entry && top) {
				top.entries.push({ n: Number(entry[1]), value: entry[2] ?? "" });
			}
			name = text.match(NAME)?.[1] ?? name;
		}
	}
	return found;
}

function cfgFiles(dir: string): string[] {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name.endsWith(".cfg"))
		.map((entry) => join(entry.parentPath, entry.name));
}

/** A file without its comment lines. */
const readCfg = (file: string) =>
	readFileSync(file, "utf8").replace(COMMENT_LINES, "");

const packOf = (file: string) => basename(dirname(file)).toLowerCase();

/** The files of the packs that profiles_packs.cfg names; one that is all comments is switched off. */
const BOSS_FILES = [
	...readCfg(join(SF2, "profiles_packs.cfg")).matchAll(PACK_FILE),
]
	.flatMap((m) => cfgFiles(join(PACKS, m[1] ?? "")))
	.filter((file) => readCfg(file).trim());

/** The folders of the packs in the vote. */
const VOTED = [...readCfg(join(SF2, "profiles_packs.cfg")).matchAll(PACK)]
	.map((m) => m[1] ?? "")
	.filter((pack) => IN_VOTE.test(pack))
	.map((pack) => ([...pack.matchAll(PACK_FILE)][0]?.[1] ?? "").toLowerCase());

const PROFILE_LISTS = [
	join(SF2, "profiles.cfg"),
	...cfgFiles(join(SF2, "profiles")),
]
	.flatMap(lists)
	.filter((list) => LISTS.has(list.name));

describe("Slender Fortress boss profile lists (#43)", () => {
	test("the profiles have download lists", () => {
		expect(
			PROFILE_LISTS.filter((list) => list.name === "mod_download").length
		).toBeGreaterThan(100);
		expect(
			PROFILE_LISTS.filter((list) => list.name === "paths").length
		).toBeGreaterThan(1000);
	});

	test("every list is numbered 1..n", () => {
		const bad = PROFILE_LISTS.filter((list) =>
			list.entries.some((entry, i) => entry.n !== i + 1)
		).map(
			(list) =>
				`${list.file}:${list.line} ${list.name} ${list.entries.map((e) => e.n).join(",")}`
		);
		expect(bad).toEqual([]);
	});

	test("every file of a pack is one boss with a type (#2272)", () => {
		expect(BOSS_FILES.length).toBeGreaterThan(200);
		const bad = BOSS_FILES.filter(
			(file) => !TYPE.test(readCfg(file).match(BOSS)?.[2] ?? "")
		).map((file) => relative(PACKS, file));
		expect(bad).toEqual([]);
	});

	test("the helpers of a boss are in its pack or in core (#2273)", () => {
		const bosses = new Set(
			BOSS_FILES.map(
				(file) =>
					`${packOf(file)}/${readCfg(file).match(BOSS)?.[1]?.toLowerCase()}`
			)
		);
		const helpers = BOSS_FILES.map((file) => ({
			file,
			entries: lists(file)
				.filter((list) => list.name === "bosses")
				.flatMap((list) => list.entries),
		}));
		expect(helpers.flatMap((h) => h.entries).length).toBeGreaterThan(20);
		const bad = helpers.flatMap(({ entries, file }) =>
			entries
				.filter(({ value }) =>
					[packOf(file), "core"].every(
						(pack) => !bosses.has(`${pack}/${value.toLowerCase()}`)
					)
				)
				.map(({ value }) => `${relative(PACKS, file)}: ${value}`)
		);
		expect(bad).toEqual([]);
	});

	test("a boss that brings helpers can be picked in every pack of the vote (#2772)", () => {
		const leaders = BOSS_FILES.filter(
			(file) =>
				VOTED.includes(packOf(file)) &&
				lists(file).some((list) => list.name === "bosses")
		);
		expect(leaders.length).toBeGreaterThan(9);
		const bad = leaders
			.filter((file) => NEVER_PICKED.test(readCfg(file)))
			.map((file) => relative(PACKS, file).replaceAll("\\", "/"));
		expect(bad).toEqual([]);
	});

	test("every pack in the vote has a boss that can be picked (#2300)", () => {
		expect(VOTED.length).toBeGreaterThan(30);
		const bad = VOTED.filter((pack) =>
			BOSS_FILES.filter((file) => packOf(file) === pack).every((file) =>
				NEVER_PICKED.test(readCfg(file))
			)
		);
		expect(bad).toEqual([]);
	});

	test("the boss of the Dr. Trager Ticket is on every map (#2435)", () => {
		const file = BOSS_FILES.find(
			(path) =>
				packOf(path) === "core" && readCfg(path).match(BOSS)?.[1] === "drtrager"
		);
		expect(file).toBeDefined();
		expect(readCfg(file ?? "")).toMatch(NEVER_PICKED);
	});

	test("mat_download names materials without extension", () => {
		const bad = PROFILE_LISTS.filter(
			(list) => list.name === "mat_download"
		).flatMap((list) =>
			list.entries
				.filter((e) => MATERIAL_EXT.test(e.value))
				.map((e) => `${list.file}: ${e.value}`)
		);
		expect(bad).toEqual([]);
	});

	test("the death and scare pictures of a boss are offered by its pack (#3488)", () => {
		const offered = new Set(
			BOSS_FILES.flatMap((file) =>
				lists(file)
					.filter((list) => ["download", "mat_download"].includes(list.name))
					.flatMap((list) => list.entries)
					.map(
						({ value }) =>
							`${packOf(file)}/${value.replace(MATERIAL_EXT, "").toLowerCase()}`
					)
			)
		);
		const overlays = BOSS_FILES.flatMap((file) =>
			lists(file)
				.filter((list) => OVERLAYS.has(list.name))
				.flatMap((list) => list.entries.slice(0, 1))
				.map(({ value }) => ({ file, value }))
		).filter(({ value }) => value !== "" && !TF2_OVERLAYS.has(value));
		expect(overlays.length).toBeGreaterThan(40);
		const bad = overlays
			.filter(({ file, value }) =>
				[packOf(file), "core"].every(
					(pack) => !offered.has(`${pack}/materials/${value.toLowerCase()}`)
				)
			)
			.map(({ file, value }) => `${relative(PACKS, file)}: ${value}`);
		expect(bad).toEqual([]);
	});

	test("a death camera that waits for a picture has one (#3488)", () => {
		const waiting = BOSS_FILES.filter((file) => {
			const text = readCfg(file);
			return DEATH_CAM.test(text) && DEATH_CAM_PICTURE.test(text);
		});
		expect(waiting.length).toBeGreaterThan(10);
		const bad = waiting
			.filter(
				(file) =>
					!lists(file).some(
						(list) =>
							list.name === "overlay_player_death" &&
							list.entries.some(({ value }) => value !== "")
					)
			)
			.map((file) => relative(PACKS, file));
		expect(bad).toEqual([]);
	});

	test("download names whole model files", () => {
		const bad = PROFILE_LISTS.filter(
			(list) => list.name === "download"
		).flatMap((list) =>
			list.entries
				.filter((e) => BARE_VTX.test(e.value))
				.map((e) => `${list.file}: ${e.value}`)
		);
		expect(bad).toEqual([]);
	});

	test("a map picks a pack that is in the list, by a name of its own (#3035)", () => {
		const names = new Map<string, string>();
		for (const [, key = "", settings = ""] of readCfg(
			join(SF2, "profiles_packs.cfg")
		).matchAll(NAMED_PACK)) {
			names.set(key, settings.match(SHOWN_NAME)?.[1] ?? "");
		}
		const shown = [...names.values()].filter((name) => name !== "");
		expect(new Set(shown).size).toBe(shown.length);
		const picked = readdirSync(MAPS).flatMap((file) =>
			[...readCfg(join(MAPS, file)).matchAll(OWN_PACK)].map((m) => m[1] ?? "")
		);
		expect(picked.length).toBeGreaterThan(20);
		// The chat names the pack: without a name it would say nothing.
		expect(picked.filter((pack) => !names.get(pack))).toEqual([]);
	});
});
