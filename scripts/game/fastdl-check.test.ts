// The check that players download the listed default files (titantf/titan#5037),
// without the download server. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LIST_PATH, parseDefaults } from "./content-defaults";
import { isListed, problemsOnFastDl, RENAMED } from "./fastdl-check";
import { ROOT } from "./plugin-deps";

const bytes = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));
const entry = (path: string, text: string) => ({
	path,
	sha256: createHash("sha256").update(bytes(text)).digest("hex"),
});
const SOUND = "sound/Titan2.1/Content/Items/6/1.mp3";
const TRAIL = "materials/Titan2/Content/Items/trail/a.vmt";

describe("default files on the download server (#5037)", () => {
	test("a sound must be the same file, a material may have other line ends", () => {
		expect(isListed(entry(SOUND, "a\nb"), bytes("a\nb"))).toBe(true);
		expect(isListed(entry(SOUND, "a\nb"), bytes("a\r\nb"))).toBe(false);
		expect(isListed(entry(TRAIL, "a\nb\n"), bytes("a\r\nb\r\n"))).toBe(true);
		expect(isListed(entry(TRAIL, "a\r\nb"), bytes("a\nb"))).toBe(true);
		expect(isListed(entry(TRAIL, "a\nb"), bytes("a\nc"))).toBe(false);
	});

	test("names the old and the missing files, and looks at the new name of a renamed one", async () => {
		const [old = "", renamed = ""] = Object.entries(RENAMED)[0] ?? [];
		const listed = [
			entry("sound/same.mp3", "same"),
			entry("sound/old.mp3", "new"),
			entry("sound/gone.mp3", "gone"),
			entry(old, "44.1 kHz"),
		];
		const there = new Map([
			["sound/same.mp3", "same"],
			["sound/old.mp3", "old"],
			[old, "48 kHz"],
			[renamed, "44.1 kHz"],
		]);
		const download = (path: string) => {
			const text = there.get(path);
			return Promise.resolve(text === undefined ? null : bytes(text));
		};
		expect(await problemsOnFastDl(listed, download)).toEqual([
			"sound/gone.mp3: not on the download server",
			"sound/old.mp3: players download another version",
		]);
		there.delete(renamed);
		expect(await problemsOnFastDl(listed.slice(3), download)).toEqual([
			`${renamed}: not on the download server`,
		]);
	});

	test("every renamed file is still on the list, and the credits have the listed hash", () => {
		const list = new Map(
			parseDefaults(readFileSync(join(ROOT, LIST_PATH), "utf8")).map((e) => [
				e.path,
				e.sha256,
			])
		);
		const credits = readFileSync(
			join(ROOT, "game/custom/sounds-44k/CREDITS.md"),
			"utf8"
		);
		for (const [old, renamed] of Object.entries(RENAMED)) {
			expect(list.has(old)).toBe(true);
			expect(credits).toContain(`| \`${renamed}\` | ${list.get(old)} |`);
		}
	});
});
