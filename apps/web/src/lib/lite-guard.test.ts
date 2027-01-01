import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/*
 * Low performance mode (#1646). Every effect asks one place whether it may
 * move: lib/a11y.ts (`prefersReducedMotion`, `isLite`) or hooks/use-lite.ts
 * (`useLite`, `useStill3d`). A new effect or 3D view that doesn't is found
 * here. In CSS, what a reduced-motion rule hides is hidden in lite.css too.
 * A loop that draws every frame, and a picture that plays by itself, stand
 * still for "reduce motion" as well: no CSS rule can stop them.
 */
const ROOT = join(import.meta.dir, "../../../..");
const COMMENT = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;
const CODE = /\.tsx?$/;
const NOT_CODE = /\.(test|d)\.tsx?$/;

function readAll(dirs: string[], wanted: (file: string) => boolean) {
	return new Map(
		dirs
			.flatMap((dir) =>
				readdirSync(join(ROOT, dir), { recursive: true }).map(
					(file) => `${dir}/${String(file).replaceAll("\\", "/")}`
				)
			)
			.filter(wanted)
			.map((file) => [
				file,
				readFileSync(join(ROOT, file), "utf8").replace(COMMENT, ""),
			])
	);
}
const code = readAll(
	["apps/desktop/src", "apps/web/src", "packages/site/src"],
	(file) => CODE.test(file) && !NOT_CODE.test(file)
);
const stylesOf = (app: string) =>
	readAll([`${app}/src`], (file) => file.endsWith(".css"));

const ASKS_THE_BROWSER = /prefers-reduced-motion/;
const STARTS_3D =
	/<MercStageView\b|\bcreate(?:Merc|Play)Stage\(|\bWebGLRenderer\(|getContext\(\s*["']webgl|import\("@hype\/tf-stage"\)/;
const QUIET_PRESENT =
	/\[data-quiet\] \.adv-stage \.pr-unwrap \*,[^}]*animation: none !important/;
const GATE = /\buse(?:Still3d|Lite)\(|\bisLite\(|\bprefersReducedMotion\(/;

/** Files that draw 3D for the one file that decides whether it may start. */
const DECIDED_IN: Record<string, string> = {
	"apps/web/src/components/arcade/farm/defence/defence-3d-world.ts":
		"apps/web/src/components/arcade/farm/defence/use-defence-3d.ts",
	"apps/web/src/components/arcade/farm/farm-3d-world.ts":
		"apps/web/src/components/arcade/farm/farm-3d.tsx",
	"apps/web/src/components/arcade/sleigh/sleigh-3d-world.ts":
		"apps/web/src/components/arcade/sleigh/use-sleigh-stage.ts",
	"apps/web/src/components/casino/safe-3d/stage.ts":
		"apps/web/src/components/casino/safe-3d/safe-3d.tsx",
	"apps/web/src/components/merchants/merchant-stage.tsx":
		"apps/web/src/components/merchants/merchant-scene.tsx",
	"apps/web/src/components/pets/egg-3d/egg-scene.ts":
		"apps/web/src/components/pets/egg-3d/egg-stage.tsx",
	"apps/web/src/components/tf2/loadouts/portraits.ts":
		"apps/web/src/components/tf2/loadouts/loadout-face.tsx",
	"apps/web/src/components/tf2-scene/merc/merc-world.ts":
		"apps/web/src/components/tf2-scene/merc/use-merc-world.ts",
	// wall-scene.tsx asks canRun3d there.
	"apps/web/src/components/tf2-scene/wall/wall-world.ts":
		"apps/web/src/components/tf2-scene/merc/use-merc-world.ts",
	"apps/web/src/components/worn-look/engine-shared.ts":
		"apps/web/src/components/worn-look/worn-look-3d.tsx",
	"apps/web/src/components/xmas/gift-3d/gift-scene.ts":
		"apps/web/src/components/xmas/gift-3d/gift-3d.tsx",
	"packages/site/src/components/badges-3d/badge-stage.ts":
		"packages/site/src/components/badges-3d/badge-3d.tsx",
	"packages/site/src/components/streaks/flame-gpu.ts":
		"packages/site/src/components/streaks/flame-renderer.ts",
	// An avatar's effect and its film; the backdrop of an item asks by itself.
	"packages/site/src/components/worn-look/fx-frame.ts":
		"packages/site/src/components/flair/use-avatar-motion.ts",
};
/** 3D that a player opens on purpose, or that isn't a view at all. */
const ON_PURPOSE = [
	// The Climb: the 3D is the game.
	"apps/web/src/components/arcade/climb/use-climb.ts",
	// The item viewer opens with its Inspect button (#2037).
	"apps/web/src/components/items/inspect/tf2-stage.tsx",
	// The group photo opens with a button of its own.
	"apps/web/src/components/thanks/group-world.ts",
	// The view itself; every file that shows it is checked.
	"apps/web/src/components/tf2/merc-stage-view.tsx",
	// Ask for the name of the graphics card, and whether there is one.
	"packages/site/src/lib/renderer-name.ts",
	"packages/site/src/lib/watch-speed.ts",
];

const LOOP_GATE =
	/\b(?:useStill3d|useLite|isLite|use(?:Prefers)?ReducedMotion|prefersReducedMotion)\b/;
const SCRIPTED_MOVE = /\bsetAnimationLoop\(|\.animate\(/;
const ASKS_FOR_FRAME = /\brequestAnimationFrame\(/g;
const NAME = /[A-Za-z_]\w*/g;
/** Loops whose start is up to another file, which asks lib/a11y.ts. */
const LOOP_DECIDED_IN: Record<string, string> = {
	...DECIDED_IN,
	"apps/web/src/components/commerce/wallet/pocket-springs.ts":
		"apps/web/src/components/commerce/wallet/pocket-wallet.tsx",
	"apps/web/src/components/core/coin/coin-runtime.ts":
		"apps/web/src/components/core/coin/coin-3d.tsx",
	"apps/web/src/components/core/step-player/play-mark.tsx":
		"apps/web/src/components/core/step-player/step-player.tsx",
	"apps/web/src/components/new-year/new-year-confetti.tsx":
		"apps/web/src/components/seasonal/seasonal-layer.tsx",
	"apps/web/src/components/new-year/new-year-show.tsx":
		"apps/web/src/components/seasonal/seasonal-layer.tsx",
	"apps/web/src/components/seasonal/snowfall.tsx":
		"packages/site/src/hooks/use-seasonal-theme.ts",
	"apps/web/src/components/workshop/studio/use-frame-preview.ts":
		"apps/web/src/components/workshop/studio/crop-box.tsx",
	"packages/site/src/components/badges-3d/badge-runtime.ts":
		"packages/site/src/components/badges-3d/badge-3d.tsx",
	"packages/site/src/components/flair/living-stage.ts":
		"packages/site/src/components/flair/living-scene.tsx",
	"packages/site/src/components/flair/scene-depth.ts":
		"packages/site/src/components/flair/made-scene.tsx",
	"packages/site/src/components/flair/scene-effects/stage.ts":
		"packages/site/src/components/flair/made-scene.tsx",
};
/** Loops that are no decoration: what they do, or why they must run. */
const LOOPS_ON_PURPOSE: Record<string, string> = {
	"apps/desktop/src/components/settings-search.tsx": "waits for a row",
	"apps/desktop/src/lib/view-restore.ts": "puts the scroll place back",
	"apps/web/src/components/arcade/farm/defence/use-defence.ts": "the game",
	"apps/web/src/components/arcade/fishing/use-reel.ts": "the game",
	"apps/web/src/components/arcade/sleigh/use-sleigh.ts": "the game",
	"apps/web/src/components/casino/rhythm/use-round-clock.ts": "the game",
	"apps/web/src/components/items/preview/use-playhead.ts":
		"the place in the sound that plays",
	"apps/web/src/components/mvm/use-strip-drag.ts": "follows the finger",
	"apps/web/src/hooks/use-row-drag.ts": "follows the finger",
	"packages/site/src/components/core/rich-editor/rich-editor.tsx":
		"keeps the focus in the text",
	"packages/site/src/components/site/use-place-drag.ts": "follows the finger",
	"packages/site/src/components/social/use-picture-drag.ts":
		"follows the finger",
	"packages/site/src/lib/watch-speed.ts": "counts the frames",
};

/** Where the bracket at `open` closes. */
function closingOf(text: string, open: number): number {
	let depth = 0;
	for (let at = open; at < text.length; at += 1) {
		const sign = text[at];
		if (sign === "{" || sign === "(") {
			depth += 1;
		} else if (sign === "}" || sign === ")") {
			depth -= 1;
			if (depth === 0) {
				return at;
			}
		}
	}
	return text.length;
}

/** True when the function called `name` holds the place `at`. */
function isInside(text: string, name: string, at: number): boolean {
	const start = new RegExp(
		`\\b${name}(?: = (?:useCallback\\()?(?:async )?\\([^)]*\\)[^={]*=>|\\([^)]*\\)[^;{(]*) \\{`,
		"g"
	);
	return [...text.matchAll(start)].some((made) => {
		const open = made.index + made[0].length - 1;
		return open < at && at < closingOf(text, open);
	});
}

/** True when it moves by script: a function that asks for itself again. */
function movesByScript(text: string): boolean {
	return (
		SCRIPTED_MOVE.test(text) ||
		[...text.matchAll(ASKS_FOR_FRAME)].some((call) => {
			const open = call.index + call[0].length - 1;
			const asked = text.slice(open, closingOf(text, open)).match(NAME) ?? [];
			return asked.some((name) => isInside(text, name, call.index));
		})
	);
}

/** An `!important` in a layer wins over the rules that stop all motion. */
const FORCED_TIME =
	/\b(?:animation|transition)(?:-duration)?:([^;{}]*)!important/g;
/** Nothing, no time at all, or a short fade in place. */
const CALM_TIME = /^(?:none|0\.01ms|[a-z]+-calm-in .*)$/;
/** motion.css takes these two to nothing by itself. */
const PANEL_TIME = /var\(--panel-(?:open|close)-dur\)/;
const PANEL_STOPS =
	/(?:prefers-reduced-motion: reduce\) \{ :root|:root\[data-lite\]) \{ --panel-open-dur: 0\.01ms; --panel-close-dur: 0\.01ms; \}/g;

const REDUCED = /@media \(prefers-reduced-motion: reduce\)\s*\{/g;
const RULE = /([^{}]+)\{([^{}]*)\}/g;
const HIDES = /display:\s*none/;
const SPACE = /\s+/g;

/** Selectors that a reduced-motion block of this stylesheet hides. */
function hiddenIn(css: string): string[] {
	const hidden: string[] = [];
	for (const block of css.matchAll(REDUCED)) {
		const start = block.index + block[0].length;
		let depth = 1;
		let end = start;
		while (depth > 0 && end < css.length) {
			if (css[end] === "{") {
				depth += 1;
			} else if (css[end] === "}") {
				depth -= 1;
			}
			end += 1;
		}
		for (const [, selectors, body] of css
			.slice(start, end - 1)
			.matchAll(RULE)) {
			if (HIDES.test(body ?? "")) {
				hidden.push(
					...(selectors ?? "")
						.split(",")
						.map((one) => one.replace(SPACE, " ").trim())
				);
			}
		}
	}
	return hidden;
}

describe("low performance mode", () => {
	test("effects ask lib/a11y.ts, not the browser", () => {
		const own = [...code]
			.filter(([, text]) => ASKS_THE_BROWSER.test(text))
			.map(([file]) => file);
		expect(code.size).toBeGreaterThan(1000);
		expect(own).toEqual(["packages/site/src/lib/a11y.ts"]);
	});

	test("every 3D view waits for the mode", () => {
		const loose = [...code]
			.filter(
				([file, text]) =>
					STARTS_3D.test(text) &&
					!GATE.test(text) &&
					!GATE.test(code.get(DECIDED_IN[file] ?? "") ?? "") &&
					!ON_PURPOSE.includes(file)
			)
			.map(([file]) => file);
		expect(loose).toEqual([]);
	});

	test("a loop has a still state, or is listed with its reason", () => {
		expect(
			movesByScript("const tick = () => { requestAnimationFrame(tick); };")
		).toBe(true);
		expect(
			movesByScript("function go() { requestAnimationFrame(() => focus()); }")
		).toBe(false);
		const loose = [...code]
			.filter(
				([file, text]) =>
					!(file in LOOPS_ON_PURPOSE || LOOP_GATE.test(text)) &&
					movesByScript(text) &&
					!LOOP_GATE.test(code.get(LOOP_DECIDED_IN[file] ?? "") ?? "")
			)
			.map(([file]) => file);
		expect(loose).toEqual([]);
	});

	// An animated emote or a GIF moves whatever the CSS says.
	test("pictures that play by themselves are held at one frame", () => {
		expect(code.get("apps/web/src/components/providers.tsx")).toContain(
			"<StillPictures />"
		);
		const holder = code.get(
			"packages/site/src/components/site/still-pictures.tsx"
		);
		expect(holder).toContain("prefersReducedMotion()");
		expect(holder).toContain("movesByItself(");
	});

	// The menus of a phone slid in and out: their rule is in a layer.
	test("no CSS rule keeps its motion with !important", () => {
		const styles = new Map(
			["apps/desktop", "apps/web", "packages/ui"].flatMap((app) => [
				...stylesOf(app),
			])
		);
		const forced = [...styles].flatMap(([file, css]) =>
			[...css.matchAll(FORCED_TIME)]
				.map(([, time]) => (time ?? "").replace(SPACE, " ").trim())
				.filter((time) => !(CALM_TIME.test(time) || PANEL_TIME.test(time)))
				.map((time) => `${file}: ${time}`)
		);
		expect(forced).toEqual([]);
		const motion = styles.get("packages/ui/src/styles/motion.css") ?? "";
		expect(motion.replace(SPACE, " ").match(PANEL_STOPS)).toHaveLength(2);
	});

	// Every <Link> in view loads its page ahead. Next has no switch for that, so
	// patches/next@*.patch adds one; a new Next version needs the patch again.
	test.each(["dist/client", "dist/esm/client"])(
		"links load no page ahead (next/%s)",
		(build) => {
			const next = dirname(
				createRequire(import.meta.url).resolve("next/package.json")
			);
			const links = readFileSync(
				join(next, build, "components/links.js"),
				"utf8"
			);
			expect(links.split('hasAttribute("data-lite")')).toHaveLength(3);
			// Nor from the made-up rows of a loading placeholder, in any mode.
			expect(links).toContain(
				'closest("[skullet-loading], [data-unseen-layout]")'
			);
		}
	);

	// Secret Santa's gift went straight to the summary: nobody saw it open.
	test("a gift the player opens still plays", () => {
		const lite = readFileSync(
			join(ROOT, "packages/ui/src/styles/lite.css"),
			"utf8"
		);
		expect(lite).toContain(":not(:where([data-lite-plays]");
		for (const file of [
			"components/secret-santa/opening-stage.tsx",
			"components/xmas/advent/reveal.tsx",
		]) {
			const text = code.get(`apps/web/src/${file}`);
			expect(text).toContain("data-lite-plays=");
			expect(text).not.toContain("prefersReducedMotion");
		}
	});

	test("the quiet look opens the drawn Advent present at once", () => {
		const present = readFileSync(
			join(ROOT, "apps/web/src/components/xmas/advent/presents.css"),
			"utf8"
		);
		expect(present).toMatch(QUIET_PRESENT);
	});

	test("the lists above name files that exist", () => {
		const gone = [
			...Object.keys(LOOP_DECIDED_IN),
			...Object.keys(LOOPS_ON_PURPOSE),
			...ON_PURPOSE,
		].filter((file) => !existsSync(join(ROOT, file)));
		expect(gone).toEqual([]);
	});

	test.each([
		["apps/web", ".confetti"],
		["apps/desktop", ".ln-season"],
	])("what reduced motion hides in %s, its lite.css hides", (app, one) => {
		const styles = stylesOf(app);
		const lite = (styles.get(`${app}/src/lite.css`) ?? "").replace(SPACE, " ");
		const hidden = [...styles.values()].flatMap(hiddenIn);
		expect(hidden).toContain(one);
		expect(
			hidden.filter(
				(selector) => !lite.includes(`:root[data-lite] ${selector}`)
			)
		).toEqual([]);
	});
});
