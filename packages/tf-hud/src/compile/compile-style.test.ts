import { describe, expect, test } from "bun:test";

import { hasHudBase, NO_BASE_REASON, testBase } from "../../test/base";
import { gameRead, seenValue, text } from "../../test/compiled";
import { fakeFont } from "../../test/font";
import type { HudLayoutInput } from "../schema/layout";
import { hudLayoutSchema } from "../schema/layout";
import { findBlock, findValue, isBlock } from "../vdf/model";
import { resolveFile } from "../vdf/resolve";
import { compileHud } from "./compile";
import { HudCompileError } from "./errors";

const HEALTH = "resource/ui/hudplayerhealth.res";
const HUDLAYOUT = "scripts/hudlayout.res";
const SCOREBOARD = "resource/ui/scoreboard.res";
const BUILD = { builtin: "tf2build", id: "build", kind: "builtin" } as const;

function build(
	extra: Partial<HudLayoutInput>,
	fonts?: Map<string, Uint8Array>
) {
	const layout = hudLayoutSchema.parse({
		name: "Style",
		schemaVersion: 1,
		...extra,
	});
	return compileHud(layout, { base: testBase(), ...(fonts ? { fonts } : {}) });
}

const game = (elements: Record<string, unknown>) =>
	({ screens: { game: { elements } } }) as Partial<HudLayoutInput>;

describe.skipIf(!hasHudBase)(`compiled styles (${NO_BASE_REASON})`, () => {
	test("a hidden element is invisible and has no size", () => {
		const hud = build(game({ health: { visible: false } }));
		for (const [key, value] of [
			["visible", "0"],
			["enabled", "0"],
			["wide", "0"],
			["tall", "0"],
		]) {
			expect(seenValue(hud, HEALTH, ["HudPlayerHealth"], key ?? "")).toBe(
				value
			);
		}
	});

	test("minimal mode hides in-game decoration only, unless kept on", () => {
		const hud = build({
			...game({ ammo: { parts: { bg: { visible: true } } } }),
			toggles: {
				hitmarker: false,
				minmode: true,
				streamer: false,
				transparent: false,
			},
		});
		expect(seenValue(hud, HEALTH, ["PlayerStatusHealthImage"], "visible")).toBe(
			"0"
		);
		expect(
			seenValue(
				hud,
				"resource/ui/hudammoweapons.res",
				["HudWeaponAmmoBG"],
				"visible"
			)
		).not.toBe("0");
		expect(seenValue(hud, SCOREBOARD, ["MainBG"], "visible")).not.toBe("0");
	});

	test("streamer mode hides names and avatars that give you away", () => {
		const hud = build({
			toggles: {
				hitmarker: false,
				minmode: false,
				streamer: true,
				transparent: false,
			},
		});
		expect(seenValue(hud, SCOREBOARD, ["ServerLabelNew"], "visible")).toBe("0");
		expect(
			seenValue(
				hud,
				"resource/ui/mainmenuoverride.res",
				["FriendsContainer"],
				"visible"
			)
		).toBe("0");
	});

	test("colours go to the keys each kind of panel reads", () => {
		const hud = build(
			game({
				health: {
					parts: {
						cross: { colour: "#00ff00" },
						value: { colour: "#ff000080" },
					},
				},
			})
		);
		expect(seenValue(hud, HEALTH, ["PlayerStatusHealthValue"], "fgcolor")).toBe(
			"255 0 0 128"
		);
		expect(
			seenValue(hud, HEALTH, ["PlayerStatusHealthValue"], "fgcolor_override")
		).toBe("255 0 0 128");
		expect(
			seenValue(hud, HEALTH, ["PlayerStatusHealthImage"], "drawcolor")
		).toBe("0 255 0 255");
	});

	test("the numbers colour reaches every big number and the scheme", () => {
		const hud = build({
			theme: { colours: { numbers: "#ffffff", text: "#eeeeee" }, fonts: {} },
		});
		expect(seenValue(hud, HEALTH, ["PlayerStatusHealthValue"], "fgcolor")).toBe(
			"TitanNumbers"
		);
		expect(
			seenValue(
				hud,
				"resource/ui/hudammoweapons.res",
				["AmmoInClip"],
				"fgcolor"
			)
		).toBe("TitanNumbers");
		const colours =
			findBlock(
				resolveFile("resource/clientscheme.res", gameRead(hud)).pairs,
				"Colors"
			) ?? [];
		expect(findValue(colours, "TitanNumbers")).toBe("255 255 255 255");
		expect(findValue(colours, "TanLight")).toBe("238 238 238 255");
	});

	test("an uploaded font ships, is registered by family and used by the panel", () => {
		const fonts = new Map([["mine", fakeFont("Party Display")]]);
		const hud = build(
			{
				fonts: [{ file: "display.ttf", id: "mine", kind: "upload" }],
				...game({
					health: {
						parts: { value: { font: { font: "mine", size: 30, weight: 700 } } },
					},
				}),
			},
			fonts
		);
		expect(hud.files.get("resource/fonts/titan_mine.ttf")).toEqual(
			fonts.get("mine")
		);
		const scheme = resolveFile(
			"resource/clientscheme.res",
			gameRead(hud)
		).pairs;
		const files = findBlock(scheme, "CustomFontFiles") ?? [];
		expect(findValue(findBlock(files, "90") ?? [], "name")).toBe(
			"Party Display"
		);
		expect(findValue(files, "1")).toBe("resource/tf.ttf");
		const name =
			seenValue(hud, HEALTH, ["PlayerStatusHealthValue"], "font") ?? "";
		const font =
			findBlock(findBlock(findBlock(scheme, "Fonts") ?? [], name) ?? [], "1") ??
			[];
		expect([
			findValue(font, "name"),
			findValue(font, "tall"),
			findValue(font, "weight"),
		]).toEqual(["Party Display", "30", "700"]);
	});

	test("chat fonts are defined in the chat scheme", () => {
		const hud = build({
			fonts: [BUILD],
			...game({
				chat: { parts: { history: { font: { font: "build", size: 14 } } } },
			}),
		});
		const name =
			seenValue(hud, "resource/ui/basechat.res", ["HudChatHistory"], "font") ??
			"";
		const chat = resolveFile("resource/chatscheme.res", gameRead(hud)).pairs;
		expect(findBlock(findBlock(chat, "Fonts") ?? [], name)).toBeDefined();
	});

	test("a font role replaces TF2's family on every scheme font that uses it", () => {
		const hud = build({
			fonts: [{ builtin: "verdana", id: "plain", kind: "builtin" }],
			theme: { colours: {}, fonts: { numbers: "plain" } },
		});
		const fonts =
			findBlock(
				resolveFile("resource/clientscheme.res", gameRead(hud)).pairs,
				"Fonts"
			) ?? [];
		const families = fonts.flatMap((font) =>
			isBlock(font)
				? font.value.flatMap((entry) =>
						isBlock(entry) ? [findValue(entry.value, "name")] : []
					)
				: []
		);
		expect(families).not.toContain("TF2 Build");
		const giant =
			findBlock(findBlock(fonts, "HudFontGiantBold") ?? [], "1") ?? [];
		expect(findValue(giant, "name")).toBe("Verdana");
	});

	test("state colours and the hitmarker become animation events listed first", () => {
		const hud = build({
			theme: {
				colours: { healthBuffed: "#3399ff", uberCharged: "#ff00ff" },
				fonts: {},
			},
			toggles: {
				hitmarker: true,
				minmode: false,
				streamer: false,
				transparent: false,
			},
		});
		const events = text(hud, "scripts/hudanimations_titan.txt");
		expect(events).toContain("event HudHealthBonusPulse\r\n");
		expect(events).toContain(
			"Animate\tPlayerStatusHealthValue\tFgColor\tTitanHealthBuff"
		);
		expect(events).toContain(
			"Animate\tPlayerStatusHealthValue\tFgColor\tTanDark"
		);
		expect(events).toContain("Animate\tChargeMeter\tFgColor\tTitanUberCharged");
		expect(events).toContain("event DamagedPlayer");
		const manifest = text(hud, "scripts/hudanimations_manifest.txt");
		expect(manifest.indexOf("hudanimations_titan.txt")).toBeLessThan(
			manifest.indexOf("hudanimations_tf.txt")
		);
		expect(seenValue(hud, HUDLAYOUT, ["TitanHitmarker"], "alpha")).toBe("0");
	});

	test("see-through viewmodels add the refract panel and material", () => {
		const hud = build({
			toggles: {
				hitmarker: false,
				minmode: false,
				streamer: false,
				transparent: true,
			},
		});
		expect(
			seenValue(hud, HUDLAYOUT, ["TitanTransparentViewmodel"], "image")
		).toBe("replay/thumbnails/titan_refract");
		expect(
			text(hud, "materials/vgui/replay/thumbnails/titan_refract.vmt")
		).toContain('"$normalmap"\t\t"dev/flat_normal"');
	});

	test("font upload mistakes are reported to the user", () => {
		const upload = {
			fonts: [{ file: "a.ttf", id: "mine", kind: "upload" as const }],
		};
		expect(() => build(upload)).toThrow(HudCompileError);
		expect(() =>
			build(upload, new Map([["mine", new Uint8Array(64)]]))
		).toThrow(HudCompileError);
		expect(() => build({}, new Map([["stray", fakeFont("Stray")]]))).toThrow(
			HudCompileError
		);
	});
});
