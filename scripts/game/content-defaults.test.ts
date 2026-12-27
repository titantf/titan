// Default Titan content (#53, with #182's emotes and trails): the generator's folder rules, the committed
// list (configs/titan/content-defaults.txt), the plugin that puts it in the downloads table and the setup
// step that puts the files on the game server; and titan-effects' worn.sp, which offers the left-out files once
// somebody wears the item (#1848). The manifest is live data, so the generator runs here on a small one.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	checkLimits,
	comparePaths,
	DEFAULT_FOLDERS,
	dropUnworn,
	isDefault,
	LIST_PATH,
	MAX_DEFAULT_BYTES,
	MAX_DEFAULT_FILES,
	parseDefaults,
	parseUnworn,
	renderDefaults,
	selectDefaults,
	UNWORN_PATH,
} from "./content-defaults";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");
const entryLines = (text: string) =>
	text.split("\n").filter((line) => line !== "" && !line.startsWith("//"));

const EFFECTS = "game/tf/addons/sourcemod/scripting/titan-effects";
const EMOTES = "materials/Titan2/Content/Items/emote/";
const TRAILS = "materials/Titan2/Content/Items/trail/";
const MENTION_SOUNDS = "sound/Titan2.1/Content/Items/107/";
const SHA_LINE = /^[0-9a-f]{64} {2}(?:materials|sound)\/[A-Za-z0-9_./-]+$/;
const TOTAL = /^\/\/ (\d+) files, (\d+) bytes/m;
const DIR_FORMAT = /#define \w+_DIR_FORMAT "([^"]+)\/%s\.mp3"/g;
const VOICE_PATH = /"[a-z]+\|[^|]+\|\d+\|(Titan2\.1\/[^|]+)\/[^/|]+\|\d+"/g;
const EXIT = /\bexit\b/;
const VOICE_ROW = /"([a-z]+)\|([^|]+)\|(\d+)\|(Titan2\.1\/[^|]+)\|(\d+)"/g;
const VARIANT = /%(?:0(\d))?i/;
const SPRITE_FILE =
	/^materials\/Titan2\/Content\/Items\/(?:emote|trail)\/[A-Za-z0-9_-]+\.v(?:mt|tf)$/;
const AFK_FILE = /^materials\/Titan2\/Content\/Misc\/AFK_(\w+)\.v(?:mt|tf)$/;
const NAMED_SOUND =
	/^sound\/Titan2\.1\/Content\/Items\/(\d+)\/([A-Za-z0-9_-]+)\.mp3$/;
const WORN_FOLDER = /^\t"([^"]+\/)",$/gm;
const WORN_DAYS = /#define WORN_DAYS (\d+)/;
const WORN_CAP = /#define WORN_MAX_FILES (\d+)/;
const SNIPER = "2";

const hash = (n: number) => n.toString(16).padStart(64, "0");
const file = (path: string, size = 10, n = 1) => ({
	path,
	sha256: hash(n),
	size,
});

describe("content defaults generator", () => {
	test("picks emotes, trails, the AFK sprite and the voice-like sounds, never the big music", () => {
		const picked = selectDefaults([
			file("sound/Titan2.1/Content/Items/22/1.mp3"),
			file("sound/Titan2.1/Content/Items/24/1.mp3"),
			file("sound/Titan2.1/Content/Items/15/2.mp3"),
			file("sound/Titan2.1/Content/Items/6/1.mp3"),
			file("sound/Titan2.1/Content/Items/1/4.mp3"),
			file("sound/mvmthemes/boss.mp3"),
			file("models/Titan2/Content/Fox3/foxpyro_fix.mdl"),
			file("materials/hud/x.vtf"),
			file(`${TRAILS}a.vmt`),
			file(`${EMOTES}1_2.vtf`),
			file("materials/Titan2/Content/Misc/AFK.vmt"),
		]);
		expect(picked.map((f) => f.path)).toEqual([
			`${EMOTES}1_2.vtf`,
			`${TRAILS}a.vmt`,
			"materials/Titan2/Content/Misc/AFK.vmt",
			"sound/Titan2.1/Content/Items/15/2.mp3",
			"sound/Titan2.1/Content/Items/6/1.mp3",
		]);
		// "1/" must not match "15/", nor "6/" a "60/" folder
		expect(isDefault("sound/Titan2.1/Content/Items/1/4.mp3")).toBe(false);
		expect(isDefault("sound/Titan2.1/Content/Items/60/4.mp3")).toBe(false);
	});

	test("refuses paths and hashes the server would not take, and duplicates", () => {
		const spaced = file(`${EMOTES}a b.vtf`);
		const climbs = file(`${EMOTES}../x.vtf`);
		const badHash = { path: `${EMOTES}a.vtf`, sha256: "abc", size: 1 };
		const twice = [file(`${EMOTES}a.vtf`), file(`${EMOTES}a.vtf`)];
		expect(() => selectDefaults([spaced])).toThrow("unsafe");
		expect(() => selectDefaults([climbs])).toThrow("unsafe");
		expect(() => selectDefaults([badHash])).toThrow("sha256");
		expect(() => selectDefaults(twice)).toThrow("twice");
	});

	test("renders sha256sum lines under a header with the totals, and parses them back", () => {
		const files = selectDefaults([
			file(`${TRAILS}b.vtf`, 300, 2),
			file(`${TRAILS}b.vmt`, 100, 3),
		]);
		const text = renderDefaults(files);
		expect(text.endsWith(`${hash(2)}  ${TRAILS}b.vtf\n`)).toBe(true);
		expect(text).toContain("// 2 files, 400 bytes");
		expect(parseDefaults(text)).toEqual([
			{ sha256: hash(3), path: `${TRAILS}b.vmt` },
			{ sha256: hash(2), path: `${TRAILS}b.vtf` },
		]);
	});

	test("leaves out the items no active player has equipped", () => {
		const unworn = parseUnworn(
			`// why\r\n${TRAILS}b.vmt\r\n\n${TRAILS}b.vtf\n`
		);
		expect([...unworn]).toEqual([`${TRAILS}b.vmt`, `${TRAILS}b.vtf`]);
		const files = [
			file(`${TRAILS}a.vmt`),
			file(`${TRAILS}b.vmt`),
			file(`${TRAILS}b.vtf`),
		];
		expect(dropUnworn(files, unworn).map((f) => f.path)).toEqual([
			`${TRAILS}a.vmt`,
		]);
	});

	test("an empty, too long or too big list stops the generator", () => {
		const emote = (i: number, size = 1) => file(`${EMOTES}${i}.vtf`, size, i);
		const count = MAX_DEFAULT_FILES + 1;
		const many = Array.from({ length: count }, (_, i) => emote(i));
		const huge = emote(1, MAX_DEFAULT_BYTES + 1);
		expect(() => checkLimits([])).toThrow("no default files");
		expect(() => checkLimits(many)).toThrow("over");
		expect(() => checkLimits([huge])).toThrow("over");
		expect(() => checkLimits([emote(1)])).not.toThrow();
	});
});

describe("committed content-defaults.txt", () => {
	const text = read(LIST_PATH);
	const lines = entryLines(text);
	const paths = parseDefaults(text).map((entry) => entry.path);

	test("every line is a sha256 and a safe path in a default folder, sorted and unique", () => {
		expect(lines.length).toBeGreaterThan(0);
		expect(lines.length).toBeLessThanOrEqual(MAX_DEFAULT_FILES);
		for (const line of lines) {
			expect(line).toMatch(SHA_LINE);
		}
		for (const path of paths) {
			expect(isDefault(path)).toBe(true);
		}
		const sorted = [...new Set(paths)].sort(comparePaths);
		expect(paths).toEqual(sorted);
	});

	test("the header's file count matches the list and the size stays under the cap", () => {
		const total = text.match(TOTAL);
		expect(Number(total?.[1])).toBe(lines.length);
		expect(Number(total?.[2])).toBeLessThanOrEqual(MAX_DEFAULT_BYTES);
	});

	test("lists none of the unworn items, and those are default files without duplicates", () => {
		const source = read(UNWORN_PATH);
		const unworn = parseUnworn(source);
		expect(entryLines(source).length).toBe(unworn.size);
		expect(paths.filter((p) => unworn.has(p))).toEqual([]);
		expect([...unworn].filter((p) => !isDefault(p))).toEqual([]);
	});

	test("each default folder has files, so a pack that moved them fails here", () => {
		for (const folder of DEFAULT_FOLDERS) {
			expect(paths.some((p) => p.startsWith(folder.prefix))).toBe(true);
		}
		expect(paths).toContain("materials/Titan2/Content/Misc/AFK.vmt");
	});

	test("covers the sounds titan-effects plays to other players, not the dispenser, round-end, spawn or upgrade station music", () => {
		const sources = readdirSync(join(ROOT, EFFECTS))
			.filter((f) => f.endsWith(".sp"))
			.map((f) => read(`${EFFECTS}/${f}`))
			.join("\n");
		const dirs = new Set([
			...[...sources.matchAll(DIR_FORMAT)].map((m) => `sound/${m[1]}/`),
			...[...sources.matchAll(VOICE_PATH)].map((m) => `sound/${m[1]}/`),
		]);
		const optional = [
			"sound/Titan2.1/Content/Items/22/",
			"sound/Titan2.1/Content/Items/24/",
			"sound/Titan2.1/Content/Items/78/", // spawn music: only its owner hears it
			"sound/Titan2.1/Content/Items/81/", // upgrade station music: the same
			MENTION_SOUNDS, // only its owner hears it; voice.sp offers our own files (#2013)
		];
		for (const dir of optional) {
			expect(dirs).toContain(dir);
			expect(paths.some((p) => p.startsWith(dir))).toBe(false);
		}
		for (const dir of dirs) {
			if (!optional.includes(dir)) {
				expect(isDefault(`${dir}x.mp3`)).toBe(true);
			}
		}
	});
});

describe("defaults reach the game server and the players", () => {
	const content = read(
		"game/tf/addons/sourcemod/scripting/titan-server/content.sp"
	);
	const setup = read("game/server/setup.sh");
	const helper = read("game/server/setup-defaults.sh");

	test("titan-server adds every listed file the server has to the downloads table at map start", () => {
		const start = content.slice(content.indexOf("void Content_OnMapStart()"));
		const body = start.slice(0, start.indexOf("}"));
		expect(body).toContain("Content_LoadDefaults();");
		const at = content.indexOf("static void Content_LoadDefaults()");
		const load = content.slice(at);
		expect(at).toBeGreaterThan(-1);
		expect(load).toContain('"configs/titan/content-defaults.txt"');
		expect(load).toContain("Titan_ServerHasFile(path)");
		expect(load).toContain("AddFileToDownloadsTable(path);");
	});

	test("the server-has check finds the mixed-case files in custom/titan-defaults, not only through the lowercasing Valve file system", () => {
		// Linux srcds lowercases relative paths, so FileExists(path, true) alone found 0 of 1323 (#53).
		const shared = read(
			"game/tf/addons/sourcemod/scripting/include/titan/common/contentfile.inc"
		);
		const at = shared.indexOf("stock bool Titan_ServerHasFile(");
		expect(at).toBeGreaterThan(-1);
		const has = shared.slice(at, shared.indexOf("\n}", at));
		expect(shared).toContain(
			'#define CONTENT_DEFAULTS_DIR "custom/titan-defaults/"'
		);
		expect(has).toContain("CONTENT_DEFAULTS_DIR");
		expect(has).toContain("FileExists(onDisk)");
		expect(has).toContain("FileExists(path, true)");
		expect(helper).toContain("d=$TF/custom/titan-defaults");
	});

	test("setup.sh installs the list and runs the fetch and install of setup-defaults.sh", () => {
		expect(setup).toContain('. "$G/server/setup-defaults.sh"');
		expect(setup).toContain("defaults_fetch; defaults_install");
		expect(setup).toContain(
			'"$G/tf/addons/sourcemod/configs/titan/content-defaults.txt" "$SM/configs/titan/"'
		);
	});

	test("players download straight from fastdl.titan.tf: zeus.titan.tf redirects each file, which doubles the wait (#1690)", () => {
		const address = "https://fastdl.titan.tf/tf/";
		const cvars = read(
			"game/tf/addons/sourcemod/scripting/titan-server/cvars.sp"
		);
		expect(setup).toContain(`sv_downloadurl "${address}"`);
		expect(cvars).toContain(`"titan_fastdl_url", "${address}"`);
	});

	test("setup-defaults.sh checks every file's sha256, installs into custom/titan-defaults and never stops setup", () => {
		expect(helper).toContain("configs/titan/content-defaults.txt");
		expect(helper).toContain("https://downloads.titan.tf/content/core");
		expect(helper).toContain("sha256sum -c");
		expect(helper).toContain("custom/titan-defaults");
		expect(helper).not.toMatch(EXIT);
	});

	test("emotes and trails show to every player, not only to players whose Custom Item Sounds are on", () => {
		const visibility = read(`${EFFECTS}/visibility.sp`);
		expect(visibility).toContain("Hook_VisibleToInstalled");
		expect(visibility).not.toContain(".mute");
	});
});

describe("an item equipped after the list was made (#1848)", () => {
	const main = read("game/tf/addons/sourcemod/scripting/titan-effects.sp");
	const cache = read(`${EFFECTS}/cache.sp`);
	const worn = read(`${EFFECTS}/worn.sp`);
	const pure = read(`${EFFECTS}/worn_pure.sp`);
	const folders = [...pure.matchAll(WORN_FOLDER)].map((m) => m[1] ?? "");
	const rows = [...read(`${EFFECTS}/voice.sp`).matchAll(VOICE_ROW)];
	// What Voice_Files makes of the table: every class and variant but the sniper's never played second death cry.
	const tableFiles = rows.flatMap(
		([, category, , playerClass, format, variants]) =>
			Array.from({ length: Number(variants) }, (_, i) => i + 1)
				.filter(
					(n) => !(category === "death" && playerClass === SNIPER && n === 2)
				)
				.map((n) => {
					const name = (format ?? "").replace(VARIANT, (_all, width) =>
						String(n).padStart(Number(width ?? 0), "0")
					);
					return `sound/${name}`;
				})
	);

	test("every left-out file belongs to an item whose files worn.sp can name", () => {
		const fromTable = new Set(tableFiles);
		const kinds = new Map([
			["6", "battle"],
			["7", "medic"],
			["8", "taunt"],
			["9", "uber"],
			["15", "death"],
		]);
		const inTable = new Set(rows.map((m) => `${m[1]}|${m[2]}`));
		const named = (path: string) => {
			const [, folder = "", item = ""] = NAMED_SOUND.exec(path) ?? [];
			const kind = kinds.get(folder);
			return kind !== undefined && !inTable.has(`${kind}|${item}`);
		};
		// An AFK picture that new art replaced: no design uses it, so no player needs it.
		const afk = read(`${EFFECTS}/afk_sprite.sp`);
		expect(afk).toContain("s_AfkFiles[");
		const files = afk.slice(afk.indexOf("s_AfkFiles["));
		const shown = files.slice(0, files.indexOf("};"));
		const replaced = (path: string) => {
			const [, design] = AFK_FILE.exec(path) ?? [];
			return design !== undefined && !shown.includes(`"${design}"`);
		};
		const unnamed = [...parseUnworn(read(UNWORN_PATH))].filter(
			(path) =>
				!(
					SPRITE_FILE.test(path) ||
					fromTable.has(path) ||
					named(path) ||
					replaced(path)
				)
		);
		expect(unnamed).toEqual([]);
	});

	test("every file of the voice table is in the content pack, so no join waits for one that does not exist", () => {
		const pack = new Set(
			entryLines(
				read("game/tf/addons/sourcemod/configs/titan/content-pack.txt")
			)
		);
		expect(tableFiles.length).toBeGreaterThan(0);
		expect(tableFiles.filter((path) => !pack.has(path))).toEqual([]);
	});

	test("remembers files of the default item folders and the mention sounds only, never the big music", () => {
		const items = DEFAULT_FOLDERS.map((folder) => folder.prefix).filter(
			(prefix) => prefix.includes("/Content/Items/")
		);
		expect([...folders].sort(comparePaths)).toEqual(
			[...items, MENTION_SOUNDS].sort(comparePaths)
		);
	});

	test("looks at each loadout that loads, offers the files after the default list and keeps them on disk", () => {
		const load = cache.slice(cache.indexOf("void Cache_Load(int client)"));
		expect(load).toContain("Worn_Note(client);");
		const hook = (name: string) => {
			const at = main.indexOf(`public void ${name}()`);
			expect(at).toBeGreaterThan(-1);
			return main.slice(at, main.indexOf("\n}", at));
		};
		expect(hook("OnPluginStart")).toContain("Worn_Init();");
		// not OnMapStart: titan-server adds the default list there, after titan-effects
		expect(hook("OnConfigsExecuted")).toContain("Worn_OnConfigsExecuted();");
		expect(hook("OnMapEnd")).toContain("Worn_OnMapEnd();");
		expect(hook("OnPluginEnd")).toContain("Worn_Save();");
	});

	test("titan-server never offers the item files itself, so a join does not wait for all of them (#1690)", () => {
		const content = read(
			"game/tf/addons/sourcemod/scripting/titan-server/content.sp"
		);
		expect(worn).toContain('file.WriteLine("since %d", s_iWornSince);');
		expect(Number(pure.match(WORN_DAYS)?.[1])).toBeGreaterThan(0);
		// Every default item folder, and none of the files that must stay for everyone (mention sounds are on no list).
		const left = DEFAULT_FOLDERS.map((folder) => folder.prefix).filter(
			(prefix) => prefix.includes("/Content/Items/")
		);
		expect(content).toContain('if (StrContains(path, "/Content/Items/") != -1');
		// The AFK designs too: worn.sp names the one a player has, and everyone gets the moon.
		expect(content).toContain('StrContains(path, "/Content/Misc/AFK") != -1');
		expect(pure).toContain('\t"materials/Titan2/Content/Misc/AFK_",\n');
		expect(worn).toContain("Worn_Afk(g_sAfkSprite[client], files);");
		expect(worn).toContain("case WornKind_Afk: Worn_Afk(itemFunction, files);");
		expect(read(`${EFFECTS}/afk_sprite.sp`)).toContain(
			"AddFileToDownloadsTable(EMOTE_AFK_SPRITE);"
		);
		expect([...folders].sort(comparePaths)).toEqual(
			[...left, MENTION_SOUNDS].sort(comparePaths)
		);
	});

	test("the website's old list does not put the Seals and item files back (#1690)", () => {
		const content = read(
			"game/tf/addons/sourcemod/scripting/titan-server/content.sp"
		);
		const apply = content.slice(
			content.indexOf("static void Content_ApplyEntry(")
		);
		expect(apply).toContain(
			"if (entry.download && !Content_IsOfferedElsewhere(entry.path))"
		);
		const at = content.indexOf("static bool Content_IsOfferedElsewhere(");
		const elsewhere = content.slice(at, content.indexOf("\n}", at));
		for (const part of [
			"models/props_selbyen/seal",
			"/Content/Items/",
			"/Content/Misc/AFK",
		]) {
			expect(elsewhere).toContain(`"${part}"`);
		}
	});

	test("a server that remembers fewer kinds of items reads its saved loadouts again (#1690)", () => {
		expect(worn).toContain('file.WriteLine("kinds %d", s_iWornKinds);');
		const fill = worn.slice(worn.indexOf("void Worn_FillOnce()"));
		expect(fill.indexOf("if (s_iWornKinds >= WORN_KINDS")).toBeLessThan(
			fill.indexOf("TitanAPI_ReadSavedItems(Worn_OnSavedItem")
		);
	});

	test("offers the files used last, and only a few, at map start only (#1690)", () => {
		const define = (name: string) =>
			Number(new RegExp(`#define ${name} (\\d+)`).exec(pure)?.[1]);
		// About a quarter of a second for each file: a first join has to stay under a minute.
		expect(define("WORN_LIST_GOAL")).toBeLessThanOrEqual(60);
		expect(define("WORN_OFFER_FILES")).toBeLessThanOrEqual(24);
		expect(define("WORN_OFFER_LEAST")).toBeLessThanOrEqual(
			define("WORN_OFFER_FILES")
		);
		const start = worn.slice(worn.indexOf("void Worn_OnConfigsExecuted()"));
		expect(start).toContain("Worn_OfferFirst(waiting, room, missing)");
		const note = worn.slice(worn.indexOf("void Worn_Note(int client)"));
		expect(note).not.toContain("Worn_Offer");
		expect(read(`${EFFECTS}/voice.sp`)).not.toContain(
			"AddFileToDownloadsTable"
		);
	});

	test("stays small, leaves room in the downloads table, adds nothing twice and logs the counts", () => {
		expect(Number(WORN_CAP.exec(worn)?.[1])).toBeLessThanOrEqual(1024);
		expect(worn).toContain(
			"+ WORN_HEADROOM >= GetStringTableMaxStrings(table)"
		);
		expect(worn).toContain("Worn_IsListed(path)");
		expect(worn).toContain('LogMessage("content-worn: %d of %d files');
		const content = read(
			"game/tf/addons/sourcemod/scripting/titan-server/content.sp"
		);
		expect(content).toContain(
			'LogMessage("content-defaults: %d of %d files in the downloads table"'
		);
	});
});
