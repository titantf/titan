import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

import { PACK_ICON_KEYS, PackIcon, packTeam } from "./pack-icon";

describe("pack icons", () => {
	test("the launcher's packs have their own picture and colour", () => {
		for (const key of ["core", "maps", "mvm"]) {
			expect(PACK_ICON_KEYS).toContain(key);
		}
		expect(packTeam("core")).toBe("blu");
		expect(packTeam("maps")).toBe("grn");
		expect(packTeam("mvm")).toBe("red");
	});

	test("a new pack gets a lettered crate in a steady team colour", () => {
		const html = renderToStaticMarkup(
			<PackIcon name="Titan Halloween" pack="halloween" />
		);
		expect(html).toContain(">H</text>");
		expect(packTeam("halloween")).toBe(packTeam("halloween"));
		expect(["ylw", "blu", "grn", "red"]).toContain(packTeam("halloween"));
	});

	test("icons are hidden from screen readers unless given a label", () => {
		expect(renderToStaticMarkup(<PackIcon pack="core" />)).toContain(
			'aria-hidden="true"'
		);
		const labelled = renderToStaticMarkup(
			<PackIcon label="Titan Core" pack="core" />
		);
		expect(labelled).toContain('role="img"');
		expect(labelled).toContain('aria-label="Titan Core"');
	});

	test("every pack's TF2 item picture ships with both apps", () => {
		const apps = join(import.meta.dir, "../../../../apps");
		for (const key of PACK_ICON_KEYS.filter((k) => k !== "brand")) {
			expect(renderToStaticMarkup(<PackIcon pack={key} />)).toContain(
				`/packs/${key}.webp`
			);
			for (const app of ["web", "desktop"]) {
				expect(existsSync(join(apps, app, "public/packs", `${key}.webp`))).toBe(
					true
				);
			}
		}
	});
});
