// Gamedata check (game/server/gamedata-check.py): vtable offsets in the gamedata against a server binary.
// A wrong offset crashes the server (issue 613). CI has no TF2 binary, so the binary here is a small ELF
// library built by the test; tf2-update.sh runs the check on the real one before each server start.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "bun";

const SERVER = resolve(import.meta.dir, "../../game/server");
const CHECK = join(SERVER, "gamedata-check.py");
const GAMEDATA = resolve(SERVER, "../tf/addons/sourcemod/gamedata");
const BASE = 0x10_00;
/** The --boot branch ends on its exit 0 (two-space indent, as in tf2-update.sh). */
const BOOT_EXIT_LAST = /\n {2}exit 0[^\n]*$/;

const PLAYER = [
	"_ZN11CBaseEntity5TouchEPS_",
	"_ZN11CBasePlayer13GiveNamedItemEPKci",
	"_ZN9CTFPlayer12ForceRespawnEv",
	"_ZN9CTFPlayer13GiveNamedItemEPKciPK13CEconItemViewb",
];
// The vtable of a second base class: its ForceRespawn is not slot 2 of an entity call.
const SECOND = [
	"_ZN9CTFPlayer7ThunkedEv",
	"_ZN9CTFPlayer1AEv",
	"_ZN9CTFPlayer1BEv",
	"_ZN9CTFPlayer1CEv",
	"_ZN9CTFPlayer14OnlyInSecondEv",
];

// A function with the same check twice: only the second one, after the call to HasTheFlag, is the patch's place.
const TOUCH = "_ZN16CFuncRespawnRoom16RespawnRoomTouchEP11CBaseEntity";
const HAS_FLAG = "_ZNK9CTFPlayer10HasTheFlagEP11ETFFlagTypei";
const FLAG_CHECK = [0x84, 0xc0, 0x0f, 0x85, 0x10, 0x00, 0x00, 0x00];
// The call goes 16 bytes back, to HasTheFlag right before this function.
const TOUCH_CODE = [
	...FLAG_CHECK,
	...[0xe8, 0xe3, 0xff, 0xff, 0xff],
	...[0x83, 0xc4, 0x10],
	...FLAG_CHECK,
];
const TOUCH_PLACE = 16;

// A function that reads a member: mov eax, [eax + 512].
const BY_NAME = "_ZN15CEconItemSchema28GetAttributeDefinitionByNameEPKc";
const BY_NAME_CODE = [0x8b, 0x80, 0x00, 0x02, 0x00, 0x00, 0xc3];

/** A 32-bit ELF library with CTFPlayer's two vtables, a symbol table and one relocation. */
function library(): Buffer {
	const strings = ["\0"];
	const symbols = [Buffer.alloc(16)];
	const addSymbol = (name: string, value: number, size: number) => {
		const b = Buffer.alloc(16);
		b.writeUInt32LE(strings.join("").length, 0);
		b.writeUInt32LE(value, 4);
		b.writeUInt32LE(size, 8);
		b.writeUInt8(0x12, 12);
		b.writeUInt16LE(1, 14);
		strings.push(`${name}\0`);
		symbols.push(b);
	};
	const words: number[] = [];
	const addTable = (toTop: number, names: string[]) => {
		words.push(toTop, 0x90_00);
		for (const name of names) {
			const at = 0x50_00 + words.length * 16;
			words.push(at);
			addSymbol(name, at, 16);
		}
	};
	addTable(0, PLAYER);
	addTable(0xff_ff_ff_00, SECOND);
	addSymbol("_ZTI9CTFPlayer", 0x90_00, 12);
	addSymbol("_ZTV9CTFPlayer", BASE, words.length * 4);
	const code = words.length * 4 + 4;
	addSymbol(HAS_FLAG, BASE + code, 16);
	addSymbol(TOUCH, BASE + code + 16, TOUCH_CODE.length);
	const byName = code + 16 + TOUCH_CODE.length;
	addSymbol(BY_NAME, BASE + byName, BY_NAME_CODE.length);
	const data = Buffer.alloc(byName + BY_NAME_CODE.length);
	data.set(TOUCH_CODE, code + 16);
	data.set(BY_NAME_CODE, byName);
	words.forEach((word, i) => {
		data.writeUInt32LE(word, i * 4);
	});
	data.set([0x55, 0x89, 0xe5, 0xc3], words.length * 4);
	// slot 0 (Touch) only by relocation, as for a function from another library: symbol 1, R_386_32
	data.writeUInt32LE(0, 8);
	const relocation = Buffer.alloc(8);
	relocation.writeUInt32LE(BASE + 8, 0);
	relocation.writeUInt32LE(0x1_01, 4);

	const parts: [number, Buffer, number, number, number][] = [
		[0, Buffer.alloc(0), 0, 0, 0],
		[1, data, BASE, 0, 0],
		[2, Buffer.concat(symbols), 0, 3, 16],
		[3, Buffer.from(strings.join(""), "latin1"), 0, 0, 0],
		[9, relocation, 0, 2, 8],
	];
	const header = Buffer.alloc(52);
	header.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]);
	let offset = header.length;
	const table = parts.map(([type, content, address, link, entry]) => {
		const b = Buffer.alloc(40);
		b.writeUInt32LE(type, 4);
		b.writeUInt32LE(address, 12);
		b.writeUInt32LE(offset, 16);
		b.writeUInt32LE(content.length, 20);
		b.writeUInt32LE(link, 24);
		b.writeUInt32LE(entry, 36);
		offset += content.length;
		return b;
	});
	header.writeUInt32LE(offset, 32);
	header.writeUInt16LE(40, 46);
	header.writeUInt16LE(parts.length, 48);
	return Buffer.concat([header, ...parts.map((part) => part[1]), ...table]);
}

const offsets = (values: Record<string, number>, platform = "linux") =>
	`"Offsets" { ${Object.entries(values)
		.map(
			([key, value]) => `"${key}" { "windows" "1" "${platform}" "${value}" }`
		)
		.join("\n")} }`;
const games = (body: string) => `"Games"\n{\n${body}\n}\n`;

let root = "";
let binary = "";

async function run(command: string[]) {
	const p = spawn(command, { stdout: "pipe", stderr: "pipe" });
	const [out, err] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
	]);
	return { code: await p.exited, out, err };
}

const check = (...args: string[]) =>
	run(["python3", "-I", CHECK, binary, ...args]);

function gamedata(name: string, text: string): string {
	const path = join(root, name);
	writeFileSync(path, text);
	return path;
}

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "titan-gamedata-"));
	binary = join(root, "server_srv.so");
	writeFileSync(binary, library());
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("gamedata-check.py", () => {
	test("right offsets pass, also through a relocation", async () => {
		const path = gamedata(
			"right.txt",
			games(
				`"tf" { ${offsets({ "CTFPlayer::Touch": 0, "CTFPlayer::ForceRespawn": 2 })} }`
			)
		);
		const result = await check(path);
		expect(result.code).toBe(0);
		expect(result.out).toBe(
			"1 files: 2 offsets right, 0 wrong, 0 not in a vtable (not checked), 0 stale signatures\n"
		);
	});

	test("a wrong offset fails and names file, key and the right number", async () => {
		const path = gamedata(
			"wrong.txt",
			games(`"tf" { ${offsets({ "CTFPlayer::ForceRespawn": 1 })} }`)
		);
		const result = await check(path, "--quiet");
		expect(result.code).toBe(1);
		expect(result.out).toBe(
			"WRONG wrong.txt: CTFPlayer::ForceRespawn is 1, must be 2\n"
		);
	});

	test("a bare key and an overload mean the function the plugins call", async () => {
		const path = gamedata(
			"overload.txt",
			games(`"tf" { ${offsets({ GiveNamedItem: 1 })} }`)
		);
		expect((await check(path)).out).toContain(
			"GiveNamedItem is 1, must be 3\n"
		);
	});

	test("only the first vtable of a class counts", async () => {
		const path = gamedata(
			"second.txt",
			games(`"tf" { ${offsets({ "CTFPlayer::OnlyInSecond": 4 })} }`)
		);
		const result = await check(path);
		expect(result.code).toBe(1);
		expect(result.out).toContain("the binary has no such virtual function");
	});

	test("reads the sections and the platform SourceMod reads for TF2", async () => {
		const wrong = offsets({ "CTFPlayer::ForceRespawn": 9 });
		const path = gamedata(
			"sections.txt",
			games(`// comment with "quotes" {
				"cstrike" { ${wrong} }
				"#default" { "#supported" { "game" "dod" } ${wrong} }
				"#default" { "#supported" { "engine" "css" "game" "tf" } ${offsets({ "CTFPlayer::Touch": 0 })} }
				/* "tf" { ${wrong} } */
				"tf" { ${offsets({ "CTFPlayer::ForceRespawn": 9 }, "linux64")} }`)
		);
		const result = await check(path);
		expect(result.code).toBe(0);
		expect(result.out).toContain("1 offsets right, 0 wrong");
	});

	test("SourceMod's own folders: the files it reads for TF2, by its short names, also with --like", async () => {
		const folder = join(root, "own");
		const like = join(root, "like");
		mkdirSync(join(folder, "sdkhooks.games"), { recursive: true });
		mkdirSync(like, { recursive: true });
		const put = (name: string, values: Record<string, number>) =>
			writeFileSync(
				join(folder, "sdkhooks.games", name),
				games(`"#default" { ${offsets(values)} }`)
			);
		writeFileSync(
			join(folder, "sdkhooks.games/master.games.txt"),
			`"Game Master" {
				"common.games.txt" { }
				"engine.ep2v.txt" { "engine" "orangebox_valve" }
				"engine.css.txt" { "engine" "css" }
			}`
		);
		put("common.games.txt", { EntityListeners: 65_572 });
		put("engine.css.txt", { Touch: 9 });
		put("engine.ep2v.txt", { Touch: 0, GiveNamedItem: 1 });
		const all = "2 files: 1 offsets right, 1 wrong, 1 not in a vtable";
		// the test library has no CBasePlayer, so the short GiveNamedItem has no place
		expect((await check(folder, "--like", like)).out).toContain(all);
		put("engine.ep2v.txt", { Touch: 1 });
		expect(await check(folder, "--like", like, "--quiet")).toEqual({
			code: 1,
			out: "WRONG sdkhooks.games/engine.ep2v.txt: Touch is 1, must be 0\n",
			err: "",
		});
	});

	test("the engine's signatures are checked where the server has it: bin, not tf/bin", async () => {
		const game = join(root, "game");
		mkdirSync(join(game, "tf/bin"), { recursive: true });
		mkdirSync(join(game, "bin"), { recursive: true });
		const server = join(game, "tf/bin/server_srv.so");
		writeFileSync(server, library());
		writeFileSync(join(game, "bin/engine_srv.so"), library());
		const path = gamedata(
			"engine.txt",
			games(`"tf" { "Signatures" {
				"Here" { "library" "engine" "linux" "@${TOUCH}" }
				"Gone" { "library" "engine" "linux" "@_Z4Gonev" }
			} }`)
		);
		expect(
			(await run(["python3", "-I", CHECK, server, path, "--quiet"])).out
		).toBe("STALE engine.txt: signature Gone is not in engine_srv.so\n");
	});

	test("struct members are counted, a stale signature warns without failing", async () => {
		const path = gamedata(
			"other.txt",
			games(`"tf" { ${offsets({ "CTFPlayer::m_pOuter": 5, "sizeof(CUtlMap)": 8 })}
				"Signatures" {
					"Here" { "library" "server" "linux" "@_ZN9CTFPlayer12ForceRespawnEv" }
					"Bytes" { "library" "server" "linux" "\\x55\\x2A\\xE5\\xC3" }
					"Gone" { "library" "server" "linux" "\\x55\\x2A\\xE5\\xC4" }
				} }`)
		);
		const result = await check(path);
		expect(result.code).toBe(0);
		expect(result.out).toBe(
			"STALE other.txt: signature Gone is not in server_srv.so\n" +
				"1 files: 0 offsets right, 0 wrong, 2 not in a vtable (not checked), 1 stale signatures\n"
		);
	});

	test("a member of the item schema must be where the game's own function reads it", async () => {
		const member = (offset: number) =>
			games(
				`"tf" { ${offsets({ "CEconItemSchema::m_AttributeMap": offset })} }`
			);
		const path = gamedata("tf2.econ_data.txt", member(512));
		const right = await check(path);
		expect(right.code).toBe(0);
		expect(right.out).toContain("1 offsets right, 0 wrong, 0 not in a vtable");
		gamedata("tf2.econ_data.txt", member(476));
		expect(await check(path, "--quiet")).toEqual({
			code: 1,
			out: `WRONG tf2.econ_data.txt: CEconItemSchema::m_AttributeMap is 476, but ${BY_NAME} does not use that place\n`,
			err: "",
		});
	});

	const place = (offset: number) =>
		games(`"tf" {
			"Signatures" { "Touch" { "library" "server" "linux" "@${TOUCH}" } }
			"Addresses" { "Patch_RespawnRoomTouch" {
				"windows" { "signature" "Touch" "offset" "1" }
				"linux" { "signature" "Touch" "offset" "${offset}" }
			} } }`);

	test("a patch at the right place passes, a moved one fails and gets the right number", async () => {
		const path = gamedata("tfgo.txt", place(TOUCH_PLACE));
		const right = await check(path);
		expect(right).toEqual({
			code: 0,
			out: "1 files: 1 offsets right, 0 wrong, 0 not in a vtable (not checked), 0 stale signatures\n",
			err: "",
		});
		// 0 has the same check, but not after HasTheFlag
		for (const offset of [0, 9]) {
			gamedata("tfgo.txt", place(offset));
			const wrong = await check(path, "--quiet");
			expect(wrong.code).toBe(1);
			expect(wrong.out).toBe(
				`WRONG tfgo.txt: patch Patch_RespawnRoomTouch is at ${offset}, must be ${TOUCH_PLACE}\n`
			);
		}
	});

	test("a patch with its own check only warns when its code moved", async () => {
		const own = (offset: string) =>
			games(`"tf" {
				"Signatures" { "Touch" { "library" "server" "linux" "@${TOUCH}" } }
				"MemPatches" { "Own" { "signature" "Touch"
					"linux" { "offset" "${offset}" "verify" "\\x84\\x2A\\x0F" "patch" "\\x90" }
				} } }`);
		const path = gamedata("own.txt", own("10h"));
		expect(await check(path, "--quiet")).toEqual({ code: 0, out: "", err: "" });
		gamedata("own.txt", own("9h"));
		expect(await check(path, "--quiet")).toEqual({
			code: 0,
			out: "STALE own.txt: patch Own does not find its code at 9\n",
			err: "",
		});
	});

	test("a patch that the plugin looks for itself must be found as often as it expects", async () => {
		const search = (code: string, bits: number, wildcard = "\\xC0\\xC1") =>
			games(`"tf" {
				"Keys" {
					"PatchSearch_Speed01" { "linux" "${code}" "windows" "\\x90" }
					"PatchSearch_Speed02" { "windows" "\\x90" }
					"PatchCount_Speed" "2"
					"PatchBits_Speed" "${bits}"
					"PatchWildcard_Speed" "${wildcard}"
				}
				"Signatures" { "CTFPlayer::TeamFortress_CalculateMaxSpeed" { "library" "server" "linux" "@${TOUCH}" } }
			}`);
		const wrong = (found: number) => ({
			code: 1,
			out: `WRONG randomizer.txt: PatchSearch_Speed finds ${found} places in CTFPlayer::TeamFortress_CalculateMaxSpeed, must be 2\n`,
			err: "",
		});
		// the function has "test al, al; jnz" at 0 and at 16
		const here = "\\x84\\x2A\\x0F\\x85";
		const path = gamedata("randomizer.txt", search(here, 20));
		expect(await check(path, "--quiet")).toEqual({ code: 0, out: "", err: "" });
		gamedata("randomizer.txt", search(here, 19));
		expect(await check(path, "--quiet")).toEqual(wrong(1));
		gamedata("randomizer.txt", search(here, 20, "\\xC1"));
		expect(await check(path, "--quiet")).toEqual(wrong(0));
		gamedata("randomizer.txt", search("\\x83\\xFF\\x2A\\x0F", 20));
		expect(await check(path, "--quiet")).toEqual(wrong(0));
	});

	test("a check that cannot run exits 2", async () => {
		const broken = gamedata("broken.so", "not a library");
		const path = gamedata("any.txt", games(""));
		const result = await run(["python3", "-I", CHECK, broken, path]);
		expect(result.code).toBe(2);
		expect(result.err).toContain("is not an ELF file");
	});

	test("every offset in this repo's gamedata names a class function or is on the skip list", async () => {
		const code = `
import glob, importlib.util, sys
spec =importlib.util.spec_from_file_location("check", sys.argv[1])
check = importlib.util.module_from_spec(spec); spec.loader.exec_module(check)
for path in sorted(glob.glob(sys.argv[2] + "/*.txt")):
    offsets, signatures = check.read_gamedata(path, "linux")
    assert offsets or signatures, path + " has nothing for TF2"
    for key in offsets:
        if not check.SKIP.search(key) and "::" not in check.ALIAS.get(key, key): print(path, key)
    name = path.replace("\\\\", "/").rsplit("/", 1)[1]
    for key, (_, _, verify) in check.read_places(path, "linux").items():
        # our CBaseNPC build looks for this place itself (issue 1805)
        if (name, key) == ("cbasenpc.txt", "GetAnimationEvent"): continue
        if not verify and key not in check.PATCHES.get(name, {}): print(name, key, "is a fixed place in the code: add it to PATCHES")
`;
		const result = await run(["python3", "-I", "-c", code, CHECK, GAMEDATA]);
		expect(result).toEqual({ code: 0, out: "", err: "" });
	});
});

describe("wiring", () => {
	const setup = readFileSync(join(SERVER, "setup.sh"), "utf8");
	const update = readFileSync(join(SERVER, "tf2-update.sh"), "utf8");

	test("setup installs every gamedata file of the repo after the archive's, and the check", () => {
		const install =
			'tf2_install "$G"/tf/addons/sourcemod/gamedata/*.txt "$SM/gamedata/"';
		expect(setup).toContain(install);
		expect(setup.indexOf(install)).toBeGreaterThan(
			setup.indexOf("\naddons_install\n")
		);
		expect(setup).toContain('"$G/server/gamedata-check.py"');
		expect(readdirSync(GAMEDATA)).toContain("tf2.infiniteammo.txt");
	});

	test("tf2-update.sh --boot logs each wrong offset and goes on", async () => {
		const body = update.slice(
			update.indexOf("gamedata(){"),
			update.indexOf("\nver(){")
		);
		const boot = update.slice(update.indexOf('= "--boot"'));
		const start = boot.slice(0, boot.indexOf("\nfi\n"));
		expect(start).toContain("\n  gamedata\n");
		expect(start).toMatch(BOOT_EXIT_LAST);

		const tree = join(root, "boot");
		const installed = join(tree, "T/tf/addons/sourcemod/gamedata");
		const repo = join(tree, "R/src/game/tf/addons/sourcemod/gamedata");
		for (const dir of [
			installed,
			repo,
			join(tree, "R/bin"),
			join(tree, "T/tf/bin"),
		]) {
			mkdirSync(dir, { recursive: true });
		}
		writeFileSync(join(tree, "R/bin/gamedata-check.py"), readFileSync(CHECK));
		writeFileSync(join(tree, "T/tf/bin/server_srv.so"), library());
		const wrong = games(`"tf" { ${offsets({ "CTFPlayer::Touch": 3 })} }`);
		writeFileSync(join(installed, "ours.txt"), wrong);
		writeFileSync(join(installed, "archive-only.txt"), wrong);
		writeFileSync(join(repo, "ours.txt"), wrong);
		const script = `set -u; T='${tree}/T'; R='${tree}/R'; say(){ echo "log: $*"; }\n${body}\ngamedata; echo "exit $?"`;
		const result = await run(["bash", "-c", script]);
		expect(result.out).toBe(
			"log: GAMEDATA WARNING: WRONG ours.txt: CTFPlayer::Touch is 3, must be 0\n" +
				"log: GAMEDATA WARNING: check exit 1, plugins with a WRONG offset can crash the server\n" +
				"exit 0\n"
		);
		expect(result.err).toContain("WRONG ours.txt");
	});

	test("staff hear once about what an update broke, also a stale signature, and again when the alert failed", async () => {
		const from = update.indexOf('  [ "$b" != "$(ver)" ] && touch "$G"');
		const tell = update.slice(from, update.indexOf("\n  exit 0", from));
		const flag = join(root, "gamedata.alert");
		const start = async (before: string, problems: string, sent = true) =>
			(
				await run([
					"bash",
					"-c",
					`set -u; G='${flag}'; b=${before}; name=HK; GD_OUT='${problems}'; ver(){ echo 2; }
alert(){ echo "$1|$2|$3"; return ${sent ? 0 : 1}; }\n${tell}`,
				])
			).out;
		const text =
			"gamedata|HK: the gamedata does not fit TF2 2. WRONG can crash the server, STALE switches something off.|STALE a\n";
		expect(await start("2", "STALE a")).toBe("");
		expect(await start("1", "")).toBe("");
		expect(await start("1", "STALE a", false)).toBe(text);
		expect(await start("2", "STALE a")).toBe(text);
		expect(await start("2", "STALE a")).toBe("");
		expect(await start("1", "STALE a", false)).toBe(text);
		expect(await start("2", "")).toBe("");
		expect(await start("2", "STALE a")).toBe("");
	});
});
