// A member's own theme (#1783) only points at pictures the site has, and
// brings every colour flair-theme-own.css reads.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { THEME_EFFECTS } from "@hype/contracts/theme-effects";
import { THEME_FONTS } from "@hype/contracts/theme-fonts";
import {
	themeFontFamily,
	themeFontHref,
} from "@hype/contracts/theme-lettering";
import {
	READY_SCENES,
	readyScenePath,
	THEME_MOTIONS,
} from "@hype/contracts/theme-look";
import {
	CARD_AMOUNTS,
	CARD_STYLES,
	THEME_LAYOUTS,
	THEME_MOVES,
	type ThemeCards,
} from "@hype/contracts/theme-parts";
import {
	patternPath,
	SCENE_LAYERS,
	sceneLayerPath,
	sceneThumbPath,
} from "@hype/contracts/theme-scenery";
import { DRAWN_SCENES, THEME_PATTERNS } from "@hype/contracts/theme-scenes";

import {
	dressing,
	lettering,
	MOTION_LAYERS,
	ownThemeColours,
	scenePicture,
	sceneVars,
} from "@/components/flair/own-theme";
import { PAINTERS } from "@/components/flair/scene-effects/paint";
import { countOf } from "@/components/flair/scene-effects/show";
import { EFFECT_SPECS } from "@/components/flair/scene-effects/specs";
import { layerFiles } from "@/components/flair/theme-scene";

const inPublic = (path: string) =>
	existsSync(new URL(`../../../public${path}`, import.meta.url));
const css = readFileSync(
	new URL("../../flair-theme-own.css", import.meta.url),
	"utf8"
);
const parts = readFileSync(
	new URL("../../flair-theme-parts.css", import.meta.url),
	"utf8"
);
const CARDS: ThemeCards = {
	alpha: 40,
	blur: 12,
	border: 1,
	corners: 20,
	page: 60,
	shadow: 30,
	style: "glass",
};
const PALETTE = {
	button: "#ffc46b",
	card: "#1d2230",
	page: "#10131c",
	text: "#f2f4fa",
};
const CROP = { x: 20, y: 80, zoom: 2 };

describe("own theme", () => {
	test("every ready-made scene and moving layer has its pictures", () => {
		const scenes = READY_SCENES.flatMap((scene) => [
			readyScenePath(scene),
			readyScenePath(scene, "phone"),
		]);
		const layers = THEME_MOTIONS.flatMap((motion) =>
			MOTION_LAYERS[motion].flatMap(({ layer, slug }) =>
				Object.values(layerFiles(slug, layer, false))
			)
		);
		expect([...scenes, ...layers].filter((path) => !inPublic(path))).toEqual(
			[]
		);
	});

	test("every drawn scene and pattern has its pictures", () => {
		const scenes = DRAWN_SCENES.flatMap(({ id }) =>
			(["day", "night"] as const).flatMap((time) => [
				sceneThumbPath(id, time),
				...SCENE_LAYERS.map((layer) => sceneLayerPath(id, layer, time)),
			])
		);
		const patterns = THEME_PATTERNS.map(({ id }) => patternPath(id));
		expect([...scenes, ...patterns].filter((path) => !inPublic(path))).toEqual(
			[]
		);
	});

	test("every moving effect can be drawn, and never too much of it", () => {
		// These two are more than pictures that move: show.ts draws them itself.
		const drawn = new Set([
			"lightning",
			"fireworks",
			...Object.keys(EFFECT_SPECS).filter((id) => PAINTERS[id]?.length),
		]);
		expect(THEME_EFFECTS.filter(({ id }) => !drawn.has(id))).toEqual([]);
		const field = { height: 1080, night: true, sharp: 1, width: 1920 };
		for (const { count } of Object.values(EFFECT_SPECS)) {
			expect(countOf(count, 100, field)).toBeLessThanOrEqual(320);
		}
	});

	test("the colours picked on top are set only when they were picked", () => {
		const set = ownThemeColours({
			day: { ...PALETTE, link: "#c0ffee" },
			night: PALETTE,
		});
		expect(set).toMatchObject({ "--day-link": "#c0ffee" });
		expect(Object.keys(set)).not.toContain("--night-link");
		expect(css).toContain("var(--day-link,");
	});

	test("sets every colour the stylesheet reads", () => {
		const set = Object.keys(ownThemeColours({ day: PALETTE, night: PALETTE }));
		// The scene's own pictures (`--day-phone`) are no colours.
		const pictures = Object.keys(
			sceneVars({ kind: "theme", theme: "theme-mvm" })
		);
		const read = [...css.matchAll(/var\((--(?:day|night)-[a-z]+)\)/g)]
			.map((match) => match[1] ?? "")
			.filter((name) => !pictures.includes(name));
		expect(read).toHaveLength(set.length);
		expect(read.sort()).toEqual(set.sort());
	});

	test("every card style, move and layout has its rule", () => {
		const named = Object.entries({ ...THEME_LAYOUTS, ...THEME_MOVES }).flatMap(
			([part, choices]) => choices.map((choice) => `${part}-${choice}`)
		);
		// A solid card and a square picture are what the shared rule draws.
		const plain = new Set(["shape-square", "solid"]);
		const names = [...CARD_STYLES, ...named].filter((name) => !plain.has(name));
		expect(names.filter((name) => !parts.includes(`~="${name}"`))).toEqual([]);
	});

	// With the name in the middle the featured stats stayed at the left.
	test("the featured stats stand where the layout puts the name", () => {
		const hero = readFileSync(
			new URL("../social/featured-stats-hero.tsx", import.meta.url),
			"utf8"
		);
		expect(hero).toContain('data-slot="profile-stats"');
		const rule = parts.split('[data-slot="profile-stats"] {')[1] ?? "";
		expect(rule).toContain(
			"margin-inline: var(--beside-start) var(--beside-end);"
		);
		expect(rule).toContain("justify-content: var(--at);");
	});

	test("a design without cards, moves or layout is drawn as before", () => {
		expect(dressing({})).toEqual({ tokens: undefined, vars: undefined });
	});

	test("cards bring their amounts, and say when the page is clear", () => {
		const { tokens, vars } = dressing({
			cards: CARDS,
			layout: { place: "center" },
			moves: { entrance: "rise" },
		});
		expect(tokens).toBe("cards glass clear place-center entrance-rise");
		expect(Object.keys(vars ?? {})).toHaveLength(CARD_AMOUNTS.length);
		for (const name of Object.keys(vars ?? {})) {
			expect(parts).toContain(`var(${name})`);
		}
		expect(dressing({ cards: { ...CARDS, page: 100 } }).tokens).toBe(
			"cards glass"
		);
	});

	test("every font has its stylesheet, its files and its licence", () => {
		const read = (path: string) =>
			readFileSync(new URL(`../../../public${path}`, import.meta.url), "utf8");
		const licences = read("/fonts/theme/LICENSES.txt");
		for (const { id, name, weights } of THEME_FONTS) {
			const sheet = read(themeFontHref(id));
			const files = [...sheet.matchAll(/url\("\.\/([^"]+)"\)/g)].map(
				(match) => `/fonts/theme/${match[1]}`
			);
			expect(files.length).toBeGreaterThan(0);
			expect(files.filter((path) => !inPublic(path))).toEqual([]);
			expect(sheet).toContain(`font-family: "${themeFontFamily(id)}"`);
			for (const weight of [weights[0], weights.at(-1)]) {
				expect(sheet).toMatch(new RegExp(`font-weight:[ \\d]* ${weight}\\b`));
			}
			expect(licences).toContain(`- ${name}: `);
		}
		expect(new Set(THEME_FONTS.map(({ id }) => id)).size).toBe(
			THEME_FONTS.length
		);
	});

	test("fonts: what they load and what the stylesheet reads", () => {
		const font = { id: "bangers", size: 120, spacing: -2, weight: 400 };
		const both = lettering({ head: font, text: font });
		expect(both?.sheets).toEqual(["/fonts/theme/bangers.css"]);
		const read = [...css.matchAll(/var\((--theme-(?:head|text)-[a-z]+)\)/g)];
		expect([...new Set(read.map((match) => match[1] ?? ""))].sort()).toEqual(
			Object.keys(both?.vars ?? {}).sort()
		);
		expect(lettering(undefined)).toBeUndefined();
		expect(lettering({ text: { ...font, id: "site" } })).toMatchObject({
			sheets: [],
			tokens: "text",
		});
	});

	test("a picture keeps its point in view, on a phone its own", () => {
		const url = "https://media.titan.tf/uploads/a.webp";
		const vars = sceneVars({
			desktop: CROP,
			kind: "picture",
			phone: { ...CROP, zoom: 1 },
			upload: "a",
			url,
		});
		expect(vars).toMatchObject({
			"--at": "20% 80%",
			"--at-phone": "20% 80%",
			"--picture": `url("${url}")`,
			"--zoom": "2",
			"--zoom-phone": "1",
		});
	});

	test("a blend and a shop theme's scene", () => {
		const blend = { from: "#000000", to: "#ffffff" };
		expect(
			sceneVars({ angle: 90, day: blend, kind: "blend", night: blend })
		).toMatchObject({ "--day": "linear-gradient(90deg, #000000, #ffffff)" });
		const five = { ...blend, mid: ["#111111", "#222222", "#333333"] };
		expect(
			sceneVars({ angle: 90, day: five, kind: "blend", night: blend })
		).toMatchObject({
			"--day":
				"linear-gradient(90deg, #000000, #111111, #222222, #333333, #ffffff)",
		});
		expect(sceneVars({ kind: "theme", theme: "theme-mvm" })).toMatchObject({
			"--night-phone": 'url("/themes/mvm/night-phone.webp")',
		});
	});

	test("the picture asked for early is the one a computer shows", () => {
		const blend = { from: "#000000", to: "#ffffff" };
		expect(
			scenePicture({ angle: 90, day: blend, kind: "blend", night: blend })
		).toBeUndefined();
		for (const scene of [
			{ kind: "theme", theme: "theme-mvm" },
			...READY_SCENES.map(({ id }) => ({ id, kind: "ready" }) as const),
		] as const) {
			const picture = scenePicture(scene) ?? "";
			expect(inPublic(picture)).toBe(true);
			expect(sceneVars(scene)).toMatchObject({
				"--night": `url("${picture}")`,
			});
		}
	});
});
