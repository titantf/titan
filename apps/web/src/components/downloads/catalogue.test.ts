import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PACK_ICON_KEYS } from "@hype/ui/components/pack-icon";

import { SECTIONS } from "./catalogue";
import { SPRAY_DIR, SPRAYS } from "./sprays";

const PUBLIC = join(import.meta.dir, "../../../public");
const FILE_PATH = /^\/[^?#]*\.[a-z0-9]+$/iu;

/** The file in `public/` a site path points at. */
const publicFile = (href: string) =>
	join(PUBLIC, ...decodeURI(href).split("/").filter(Boolean));

/** sha256 of the legacy site's assets/downloads/sprays files (downloads.php). */
const LEGACY_SHA256: Record<string, string> = {
	// The legacy qr.png, saved under a clearer name.
	"titan-qr.png":
		"d183209bbdc472be6120aedb33d74ed9a7b0bf815a678ef6fd63cd53d119b268",
	"titan-qr.vmt":
		"2bd2bfac3354147f45e9690d2a10485aa84ae5f4860bd5b0254fb5bf6db2498a",
	"titan-qr.vtf":
		"27dd3237108b30493ecec9c9805931423817e5010da37f66b9f63540a9efd749",
};

const sha256 = (file: string) =>
	createHash("sha256").update(readFileSync(file)).digest("hex");

const items = SECTIONS.flatMap((section) => section.items);

describe("downloads catalogue", () => {
	test("every file this site serves exists in public/", () => {
		const paths = items.flatMap((item) => [
			...item.links.map(([, href]) => href).filter((h) => FILE_PATH.test(h)),
			...(item.preview ? [item.preview.src] : []),
		]);
		expect(paths.length).toBeGreaterThan(0);
		for (const path of paths) {
			expect({ exists: existsSync(publicFile(path)), path }).toEqual({
				exists: true,
				path,
			});
		}
	});

	test("a link with a save-as name points at a file of that name", () => {
		for (const item of items) {
			for (const [, href, file] of item.links) {
				if (file) {
					expect(FILE_PATH.test(href)).toBe(true);
					expect(basename(href)).toBe(file);
				}
			}
		}
	});

	test("every download has a pack icon of its own", () => {
		for (const item of items) {
			expect(PACK_ICON_KEYS).toContain(item.icon);
		}
	});

	test("names are unique (they key the cards)", () => {
		const names = items.map((item) => item.name);
		expect(new Set(names).size).toBe(names.length);
	});
});

describe("sprays", () => {
	test("the Sprays section lists the legacy spray with its install steps", () => {
		const section = SECTIONS.find((s) => s.title === "Sprays");
		expect(section?.items).toBe(SPRAYS);
		const [spray] = SPRAYS;
		expect(spray?.install?.length).toBeGreaterThan(0);
		expect(spray?.preview?.src).toBe(`${SPRAY_DIR}/titan-qr.png`);
		expect(spray?.links.map(([, , file]) => file)).toEqual([
			"titan-qr.vmt",
			"titan-qr.vtf",
		]);
	});

	test("the spray files are byte-for-byte the legacy files", () => {
		const served = SPRAYS.flatMap((spray) => [
			...spray.links.map(([, href]) => href),
			...(spray.preview ? [spray.preview.src] : []),
		]);
		expect(served.map((href) => basename(href)).sort()).toEqual(
			Object.keys(LEGACY_SHA256).sort()
		);
		for (const href of served) {
			expect(sha256(publicFile(href))).toBe(
				LEGACY_SHA256[basename(href)] ?? ""
			);
		}
	});

	test("the VMT points at the VTF next to it in the logos folder", () => {
		const vmt = readFileSync(publicFile(`${SPRAY_DIR}/titan-qr.vmt`), "latin1");
		expect(vmt).toContain('"VGUI/logos/titan-qr"');
	});
});
