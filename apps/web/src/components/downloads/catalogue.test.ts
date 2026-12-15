import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PACK_ICON_KEYS } from "@hype/ui/components/pack-icon";

import { SECTIONS } from "./catalogue";
import { SPRAY_DIR, SPRAYS } from "./sprays";

const PUBLIC = join(import.meta.dir, "../../../public");
const FILE_PATH = /^\/[^?#]*\.[a-z0-9]+$/i;

/** The file in `public/` a site path points at. */
const publicFile = (href: string) =>
	join(PUBLIC, ...decodeURI(href).split("/").filter(Boolean));

/** sha256 of the legacy site's titan-qr.vmt (downloads.php): unchanged. */
const LEGACY_VMT_SHA256 =
	"2bd2bfac3354147f45e9690d2a10485aa84ae5f4860bd5b0254fb5bf6db2498a";

/** VTF image format 20: DXT1 with 1-bit alpha, as the legacy spray. */
const DXT1_ONEBITALPHA = 20;

const sha256 = (file: string) =>
	createHash("sha256").update(readFileSync(file)).digest("hex");

const items = SECTIONS.flatMap((section) => section.items);

describe("downloads catalogue", () => {
	test("every file this site serves exists in public/", () => {
		const paths = items.flatMap((item) => [
			...item.links.map(([, href]) => href).filter((h) => FILE_PATH.test(h)),
			...(item.art ?? []).flatMap((picture) => [
				picture.src,
				...(picture.thumb ? [picture.thumb] : []),
			]),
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

	test("every download shows real pictures, each picture once", () => {
		for (const item of items) {
			expect({ name: item.name, pictures: item.art?.length ?? 0 }).not.toEqual({
				name: item.name,
				pictures: 0,
			});
		}
		const srcs = items.flatMap((item) => item.art ?? []).map((p) => p.src);
		expect(new Set(srcs).size).toBe(srcs.length);
	});

	test("the main menu mod previews its four backgrounds by name", () => {
		const menu = items.find(
			(item) => item.name === "Main Menu Backgrounds Mod"
		);
		expect(menu?.art?.map((picture) => picture.caption)).toEqual([
			"2Fort",
			"Gravel Pit",
			"Upward",
			"Mann vs. Machine",
		]);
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
		expect(spray?.art?.[0]?.src).toBe(`${SPRAY_DIR}/titan-qr.png`);
		expect(spray?.artLayout).toBe("side");
		expect(spray?.links.map(([, , file]) => file)).toEqual([
			"titan-qr.vmt",
			"titan-qr.vtf",
		]);
	});

	test("the VMT is the legacy file", () => {
		expect(sha256(publicFile(`${SPRAY_DIR}/titan-qr.vmt`))).toBe(
			LEGACY_VMT_SHA256
		);
	});

	test("the VTF keeps the legacy format: 7.2, 512 px, DXT1 1-bit alpha, one mip", () => {
		const vtf = readFileSync(publicFile(`${SPRAY_DIR}/titan-qr.vtf`));
		expect(vtf.subarray(0, 4).toString("latin1")).toBe("VTF\0");
		expect([vtf.readUInt32LE(4), vtf.readUInt32LE(8)]).toEqual([7, 2]);
		expect([vtf.readUInt16LE(16), vtf.readUInt16LE(18)]).toEqual([512, 512]);
		expect(vtf.readUInt32LE(52)).toBe(DXT1_ONEBITALPHA);
		expect(vtf.readUInt8(56)).toBe(1);
		// TF2 refuses big sprays; the legacy file was this size too.
		expect(vtf.length).toBeLessThanOrEqual(131_280);
	});

	test("the VMT points at the VTF next to it in the logos folder", () => {
		const vmt = readFileSync(publicFile(`${SPRAY_DIR}/titan-qr.vmt`), "latin1");
		expect(vmt).toContain('"VGUI/logos/titan-qr"');
	});
});
