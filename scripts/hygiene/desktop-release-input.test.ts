// What manifest (scripts/release/desktop-assets.ts) accepts from the staged
// build artifacts before anything reaches the write-token publish step:
// real folders of regular, non-empty, release-safe files, and updater
// fragments that match the bundle's own .sig.
import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	claimScratch,
	fakeBuild,
	manifestOf,
	stageAll,
	tmp,
} from "./desktop-release-fixtures";

claimScratch();

/**
 * Every test here writes and copies files; on a busy Windows PC (antivirus
 * scanning each new file) that can pass bun's 5 s default, so each test
 * gets 30 s. The fixtures are kept small: staged() writes the staged
 * layout directly instead of building and copying it with stage().
 */
const FS_TIMEOUT_MS = 30_000;

const BUILD = { "t.AppImage": "appimage", "t.AppImage.sig": "sig-linux" };
/** The updater-linux-x86_64.json that stage() writes for BUILD. */
const GOOD = {
	key: "linux-x86_64",
	file: "t.AppImage",
	signature: "sig-linux",
};

/** A staged release with one Linux build; returns its assets dir and that build's folder. */
function staged(name: string) {
	const dir = join(tmp, name, "assets");
	const linux = join(dir, "desktop-linux-x86_64");
	fakeBuild(linux, {
		...BUILD,
		"updater-linux-x86_64.json": JSON.stringify(GOOD),
	});
	return { dir, linux };
}

/**
 * A symlink at `path` to `target`. A file symlink needs Developer Mode on
 * Windows; without it a junction to the target's folder is the same case
 * (lstat sees a link, not a regular file).
 */
function link(target: string, path: string) {
	try {
		symlinkSync(target, path, "file");
	} catch {
		symlinkSync(join(target, ".."), path, "junction");
	}
}

describe("staged files", () => {
	test(
		"a symlink in a staged folder fails",
		() => {
			const { dir, linux } = staged("symlink-file");
			const outside = join(tmp, "outside.txt");
			writeFileSync(outside, "not a build artifact");
			link(outside, join(linux, "evil.deb"));
			expect(() => manifestOf(dir)).toThrow(
				"not a regular file: desktop-linux-x86_64/evil.deb"
			);
		},
		FS_TIMEOUT_MS
	);

	test(
		"a symlinked platform folder or release folder fails",
		() => {
			const { dir } = staged("symlink-dir");
			const elsewhere = join(tmp, "elsewhere");
			mkdirSync(elsewhere, { recursive: true });
			writeFileSync(join(elsewhere, "x.deb"), "x");
			symlinkSync(elsewhere, join(dir, "desktop-linked"), "junction");
			expect(() => manifestOf(dir)).toThrow("not a directory: desktop-linked");
			const other = staged("symlink-release");
			symlinkSync(elsewhere, join(other.dir, "release"), "junction");
			expect(() => manifestOf(other.dir)).toThrow("not a directory");
		},
		FS_TIMEOUT_MS
	);

	test(
		"an odd name fails, even if it never went through stage",
		() => {
			for (const name of ["a b.deb", "evil$(id).deb", "x;y.exe"]) {
				const { dir, linux } = staged(`odd-${name.length}-${name.at(1)}`);
				writeFileSync(join(linux, name), "1");
				expect(() => manifestOf(dir), name).toThrow(
					"unexpected characters in release asset name"
				);
			}
		},
		FS_TIMEOUT_MS
	);

	test(
		"a 0-byte release file fails",
		() => {
			const { dir, linux } = staged("empty-file");
			writeFileSync(join(linux, "t.deb"), "");
			expect(() => manifestOf(dir)).toThrow(
				"empty release file desktop-linux-x86_64/t.deb"
			);
		},
		FS_TIMEOUT_MS
	);

	test(
		"an existing non-empty release folder fails; an empty or missing one works",
		() => {
			const stale = staged("release-not-empty");
			mkdirSync(join(stale.dir, "release"));
			writeFileSync(join(stale.dir, "release", "old.deb"), "stale");
			expect(() => manifestOf(stale.dir)).toThrow(
				"release folder is not empty"
			);
			const empty = staged("release-empty");
			mkdirSync(join(empty.dir, "release"));
			expect(manifestOf(empty.dir)).toContain("latest.json");
			const missing = staged("release-missing");
			expect(manifestOf(missing.dir)).toContain("latest.json");
		},
		FS_TIMEOUT_MS
	);

	test(
		"a staged latest.json or SHA256SUMS fails instead of being overwritten",
		() => {
			for (const name of ["latest.json", "SHA256SUMS"]) {
				const { dir, linux } = staged(`generated-${name}`);
				writeFileSync(join(linux, name), "forged");
				expect(() => manifestOf(dir), name).toThrow(
					`staged desktop-linux-x86_64/${name} clashes with a generated file`
				);
			}
		},
		FS_TIMEOUT_MS
	);
});

describe("updater fragments", () => {
	const fragment = (dir: string, body: unknown) =>
		writeFileSync(
			join(dir, "desktop-linux-x86_64", "updater-linux-x86_64.json"),
			JSON.stringify(body)
		);
	const good = GOOD;

	test(
		"file and signature must be non-empty strings",
		() => {
			const bad = [
				{ ...good, file: "" },
				{ ...good, file: 7 },
				{ ...good, signature: "" },
				{ ...good, signature: ["sig-linux"] },
				{ key: "linux-x86_64", file: "t.AppImage" },
				{ ...good, key: "darwin-aarch64" },
				null,
				"text",
			];
			bad.forEach((body, index) => {
				const { dir } = staged(`bad-fragment-${index}`);
				fragment(dir, body);
				expect(() => manifestOf(dir), JSON.stringify(body)).toThrow(
					"bad updater fragment desktop-linux-x86_64/updater-linux-x86_64.json"
				);
			});
		},
		FS_TIMEOUT_MS
	);

	test(
		"the signature must be the bundle's own .sig",
		() => {
			const { dir } = staged("forged-signature");
			fragment(dir, { ...good, signature: "forged" });
			expect(() => manifestOf(dir)).toThrow(
				"updater-linux-x86_64.json signature is not t.AppImage.sig"
			);
		},
		FS_TIMEOUT_MS
	);

	test(
		"the bundle's .sig must be staged beside it",
		() => {
			const { dir, linux } = staged("missing-sig");
			writeFileSync(join(linux, "u.AppImage"), "u");
			fragment(dir, { ...good, file: "u.AppImage" });
			expect(() => manifestOf(dir)).toThrow(
				"no u.AppImage.sig beside the updater bundle"
			);
		},
		FS_TIMEOUT_MS
	);

	test(
		"the fragment stage() writes is the one staged() fakes, and passes",
		() => {
			const dir = stageAll("good-fragment", { "linux-x86_64": BUILD });
			const written = readFileSync(
				join(dir, "desktop-linux-x86_64", "updater-linux-x86_64.json"),
				"utf8"
			);
			expect(JSON.parse(written)).toEqual(GOOD);
			expect(manifestOf(dir)).toContain("latest.json");
		},
		FS_TIMEOUT_MS
	);
});
