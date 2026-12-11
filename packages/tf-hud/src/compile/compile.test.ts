import { describe, expect, test } from "bun:test";

import { hasHudBase, NO_BASE_REASON, testBase } from "../../test/base";
import { seenPanel, seenValue, text } from "../../test/compiled";
import { everythingLayout } from "../../test/everything";
import { findScreen, HUD_SCREENS, partFile } from "../catalogue";
import { formatPos } from "../coords/coords";
import { HUD_PRESETS } from "../presets/presets";
import type { PlacementChange } from "../schema/layout";
import { hudLayoutSchema } from "../schema/layout";
import { findValue, isBlock } from "../vdf/model";
import { parseVdf } from "../vdf/parse";
import { readZip } from "../zip/zip";
import { compileHud, hudFolderName, PRISTINE_ROOT } from "./compile";
import { packHud } from "./package";

const BASE_LINE = /^#base "(?<base>.+)"$/mu;

function expectPlaced(
	hud: ReturnType<typeof compileHud>,
	file: string,
	panel: readonly string[],
	placement: PlacementChange | undefined
): void {
	const where = `${file}: ${panel.join("/")}`;
	const { x, y, wide, tall } = placement ?? {};
	if (!(x && y) || wide === undefined || tall === undefined) {
		throw new Error(`${where}: the layout must move it on every axis`);
	}
	const expected: Record<string, string> = {
		tall: String(tall),
		wide: String(wide),
		xpos: formatPos(x),
		ypos: formatPos(y),
	};
	const block = seenPanel(hud, file, panel) ?? [];
	const modes = block
		.filter(isBlock)
		.filter((mode) => mode.key.startsWith("if_"));
	for (const [key, value] of Object.entries(expected)) {
		expect(seenValue(hud, file, panel, key), `${where} ${key}`).toBe(value);
		const minmode = findValue(block, `${key}_minmode`);
		if (minmode !== undefined) {
			expect(minmode, `${where} ${key}_minmode`).toBe(value);
		}
		for (const mode of modes) {
			const inMode = findValue(mode.value, key);
			if (inMode !== undefined) {
				expect(inMode, `${where} ${mode.key} ${key}`).toBe(value);
			}
		}
	}
}

describe("hudFolderName", () => {
	test("makes a safe folder name", () => {
		expect(hudFolderName("My Cool HUD!")).toBe("my-cool-hud-hud");
		expect(hudFolderName("Über")).toBe("ber-hud");
		expect(hudFolderName("!!!")).toBe("titan-hud");
	});
});

describe.skipIf(!hasHudBase)(`compileHud (${NO_BASE_REASON})`, () => {
	const base = hasHudBase ? testBase() : undefined;
	const build = (layout: unknown) =>
		compileHud(hudLayoutSchema.parse(layout), { base: testBase() });

	test("an empty layout is a valid HUD of just info.vdf and a readme", () => {
		const hud = build({ name: "Plain", schemaVersion: 1 });
		expect([...hud.files.keys()]).toEqual(["info.vdf", "readme.txt"]);
		expect(text(hud, "info.vdf")).toContain('"ui_version"\t"3"');
		expect(text(hud, "readme.txt")).toContain(base?.patchVersion ?? "");
	});

	for (const preset of HUD_PRESETS) {
		test(`preset ${preset.id} builds, layers every file over its default, and zips`, () => {
			const hud = compileHud(preset.layout, { base: testBase() });
			expect(hud.files.has("info.vdf")).toBe(true);
			expect(hud.files.has("scripts/hudlayout.res")).toBe(true);
			for (const [path, content] of hud.files) {
				if (path.startsWith(PRISTINE_ROOT) || !path.endsWith(".res")) {
					continue;
				}
				const target = BASE_LINE.exec(String(content))?.[1];
				expect([path, target]).toEqual([
					path,
					expect.stringContaining(`${PRISTINE_ROOT}/${path}`),
				]);
				expect(hud.files.get(`${PRISTINE_ROOT}/${path}`)).toBe(
					base?.read(path)
				);
				expect(() => parseVdf(String(content))).not.toThrow();
			}
			const zip = readZip(packHud(hud));
			expect([...zip.keys()].sort()).toEqual(
				[...hud.files.keys()].map((path) => `${hud.folder}/${path}`).sort()
			);
			expect(
				new TextDecoder().decode(zip.get(`${hud.folder}/info.vdf`))
			).toContain(hud.folder);
		});
	}

	test("the same layout always gives the same zip", () => {
		const layout = HUD_PRESETS[1]?.layout;
		if (!layout) {
			throw new Error("No competitive preset");
		}
		expect(packHud(compileHud(layout, { base: testBase() }))).toEqual(
			packHud(compileHud(layout, { base: testBase() }))
		);
	});

	test("every moved element and part lands where TF2 reads it", () => {
		const layout = hudLayoutSchema.parse(everythingLayout());
		const hud = compileHud(layout, { base: testBase() });
		let checked = 0;
		for (const screen of HUD_SCREENS) {
			for (const def of screen.elements) {
				const style = layout.screens[screen.id]?.elements[def.id];
				for (const ref of [def, ...(def.also ?? [])]) {
					expectPlaced(hud, ref.file, ref.panel, style?.placement);
					checked += 1;
				}
				for (const part of def.parts) {
					expectPlaced(
						hud,
						partFile(def, part),
						part.panel,
						style?.parts?.[part.id]?.placement
					);
					checked += 1;
				}
			}
		}
		expect(checked).toBeGreaterThan(300);
	});

	test("drop shadows keep their distance from the label they shadow", () => {
		const layout = hudLayoutSchema.parse(everythingLayout());
		const hud = compileHud(layout, { base: testBase() });
		const ammo = findScreen("game").elements.find((def) => def.id === "ammo");
		const clip = layout.screens.game?.elements.ammo?.parts?.clip?.placement;
		expect(ammo?.partsFile).toBeDefined();
		const file = ammo?.partsFile ?? "";
		// TF2 puts AmmoInClipShadow one unit right of and below AmmoInClip.
		const delta = (pos?: { align: string; offset: number }) =>
			pos?.align === "end" ? -1 : 1;
		expect(seenValue(hud, file, ["AmmoInClipShadow"], "xpos")).toBe(
			clip?.x && formatPos({ ...clip.x, offset: clip.x.offset + delta(clip.x) })
		);
		expect(seenValue(hud, file, ["AmmoInClipShadow"], "ypos")).toBe(
			clip?.y && formatPos({ ...clip.y, offset: clip.y.offset + delta(clip.y) })
		);
		expect(seenValue(hud, file, ["AmmoInClipShadow"], "wide")).toBe(
			String(clip?.wide)
		);
	});

	test("every element setting reaches its key", () => {
		const layout = hudLayoutSchema.parse(everythingLayout());
		const hud = compileHud(layout, { base: testBase() });
		const feed = ["HudDeathNotice"];
		expect(
			seenValue(hud, "scripts/hudlayout.res", feed, "MaxDeathNotices")
		).toBe("12");
		expect(seenValue(hud, "scripts/hudlayout.res", feed, "RightJustify")).toBe(
			"1"
		);
		expect(seenValue(hud, "scripts/hudlayout.res", feed, "TeamBlue")).toBe(
			"18 171 52 255"
		);
		expect(seenValue(hud, "scripts/hudlayout.res", feed, "TextFont")).toBe(
			"Titan_TF2Build_17_500"
		);
		const damage = ["CDamageAccountPanel"];
		expect(
			seenValue(
				hud,
				"resource/ui/huddamageaccount.res",
				damage,
				"NegativeColor"
			)
		).toBe("18 171 52 255");
		expect(
			seenValue(
				hud,
				"resource/ui/huddamageaccount.res",
				damage,
				"delta_lifetime"
			)
		).toBe("10");
		for (const list of ["BluePlayerList", "RedPlayerList"]) {
			expect(
				seenValue(hud, "resource/ui/scoreboard.res", [list], "linespacing")
			).toBe("40");
		}
		expect(
			seenValue(hud, "scripts/hudlayout.res", ["TitanCrosshair"], "labelText")
		).toBe("o");
	});
});
