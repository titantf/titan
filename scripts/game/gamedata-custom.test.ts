// SourceMod reads gamedata/custom/<name> after gamedata/<name>, and its values win. game/server/gamedata-check.py
// must see what SourceMod uses, and the files that are not in this repo but that our plugins depend on.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "bun";

const GAME = resolve(import.meta.dir, "../../game");
const CHECK = join(GAME, "server/gamedata-check.py");
const CUSTOM = "tf/addons/sourcemod/gamedata/custom/sm-tf2.games.txt";
const BASE = 0x10_00;
/** "linux" "141" */
const VALUE_RE = /"(\w+)"\t+"(\d+)"/g;

/** A 32-bit ELF library with these vtables and a symbol table. */
function library(tables: Record<string, string[]>): Buffer {
	let names = "\0";
	const symbols = [Buffer.alloc(16)];
	const words: number[] = [];
	const symbol = (name: string, value: number, size: number) => {
		const b = Buffer.alloc(16);
		b.writeUInt32LE(names.length, 0);
		b.writeUInt32LE(value, 4);
		b.writeUInt32LE(size, 8);
		names += `${name}\0`;
		symbols.push(b);
	};
	for (const [cls, methods] of Object.entries(tables)) {
		const mangled = `${cls.length}${cls}`;
		const start = BASE + words.length * 4;
		symbol(`_ZTV${mangled}`, start, (methods.length + 2) * 4);
		words.push(0, 0);
		for (const name of methods) {
			const at = 0x50_00 + words.length * 16;
			words.push(at);
			symbol(`_ZN${mangled}${name.length}${name}Ev`, at, 16);
		}
	}
	const data = Buffer.alloc(words.length * 4);
	for (const [i, word] of words.entries()) {
		data.writeUInt32LE(word, i * 4);
	}
	const parts: [number, Buffer, number, number, number][] = [
		[0, Buffer.alloc(0), 0, 0, 0],
		[1, data, BASE, 0, 0],
		[2, Buffer.concat(symbols), 0, 3, 16],
		[3, Buffer.from(names, "latin1"), 0, 0, 0],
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

const offsets = (values: Record<string, number>) =>
	`"Games" { "tf" { "Offsets" { ${Object.entries(values)
		.map(([key, value]) => `"${key}" { "linux" "${value}" }`)
		.join("\n")} } } }\n`;

let root = "";
let installed = "";
let repo = "";

const put = (path: string, values: Record<string, number>) =>
	writeFileSync(join(installed, path), offsets(values));

async function check() {
	const binary = join(root, "server_srv.so");
	const command = ["python3", "-I", CHECK, "--like", repo, binary, installed];
	const p = spawn(command, { stdout: "pipe", stderr: "pipe" });
	const [out, err] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
	]);
	return { code: await p.exited, out, err };
}

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "titan-gamedata-custom-"));
	installed = join(root, "installed");
	repo = join(root, "repo");
	mkdirSync(join(installed, "custom"), { recursive: true });
	mkdirSync(repo);
	writeFileSync(
		join(root, "server_srv.so"),
		library({
			CTFPlayer: ["Spawn", "ForceRespawn"],
			CTFGameRules: ["IsSomethingElse", "AlsoElse", "IsHolidayActive"],
		})
	);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("gamedata-check.py --like", () => {
	test("checks SourceMod's TF2 file, although this repo does not have it", async () => {
		put("sm-tf2.games.txt", {
			ForceRespawn: 1,
			IsHolidayActive: 1,
			SomethingNew: 7,
		});
		const { code, out } = await check();
		expect(out).toContain(
			"WRONG sm-tf2.games.txt: IsHolidayActive is 1, must be 2\n"
		);
		expect(out).toContain("1 offsets right, 1 wrong, 1 not in a vtable");
		expect(code).toBe(1);
	});

	test("the value of the custom file wins, as in SourceMod", async () => {
		put("sm-tf2.games.txt", { ForceRespawn: 1, IsHolidayActive: 1 });
		put("custom/sm-tf2.games.txt", { IsHolidayActive: 2 });
		const right = await check();
		expect(right.out).toContain("2 offsets right, 0 wrong");
		expect(right.code).toBe(0);

		put("custom/sm-tf2.games.txt", { IsHolidayActive: 0 });
		const wrong = await check();
		expect(wrong.out).toContain("IsHolidayActive is 0, must be 2");
		expect(wrong.code).toBe(1);
		rmSync(join(installed, "custom/sm-tf2.games.txt"));
	});

	test("checks the file of TF2Utils and each file with a custom one, no other file of an archive", async () => {
		put("sm-tf2.games.txt", { IsHolidayActive: 2 });
		put("tf2.utils.nosoop.txt", {
			"CTFPlayer::ForceRespawn()": 0,
			"CTFPlayer::m_hMyWearables": 3848,
		});
		put("with-custom.txt", { "CTFPlayer::Spawn": 0 });
		put("custom/with-custom.txt", { "CTFPlayer::Spawn": 1 });
		put("archive-only.txt", { "CTFPlayer::Spawn": 1 });
		const { code, out } = await check();
		expect(out).toContain(
			"WRONG tf2.utils.nosoop.txt: CTFPlayer::ForceRespawn() is 0, must be 1\n"
		);
		expect(out).toContain(
			"WRONG with-custom.txt: CTFPlayer::Spawn is 1, must be 0\n"
		);
		expect(out).not.toContain("archive-only.txt");
		expect(out).toContain("3 files: 1 offsets right, 2 wrong, 1 not in");
		expect(code).toBe(1);
	});
});

describe("the custom gamedata of this repo", () => {
	test("only corrects the holiday check of the pinned SourceMod build", () => {
		const text = readFileSync(join(GAME, CUSTOM), "utf8");
		const values = [...text.matchAll(VALUE_RE)].map((m) => m.slice(1, 3));
		expect(values).toEqual([
			["windows", "140"],
			["windows64", "140"],
			["linux", "141"],
			["linux64", "141"],
		]);
		// another build can have the right value already: look at the file again with a new pin
		const lock = readFileSync(join(GAME, "vendor/lock.json"), "utf8");
		expect(lock).toContain("1.12.0-git7265");
	});

	test("setup installs it in the folder that SourceMod reads second", () => {
		const setup = readFileSync(join(GAME, "server/setup.sh"), "utf8");
		const install =
			'tf2_install "$G"/tf/addons/sourcemod/gamedata/custom/*.txt "$SM/gamedata/custom/"';
		expect(setup).toContain(install);
		expect(setup.indexOf('"$SM/gamedata/custom"\n')).toBeGreaterThan(0);
		expect(setup.indexOf('"$SM/gamedata/custom"\n')).toBeLessThan(
			setup.indexOf(install)
		);
	});
});
