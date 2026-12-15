// Renders the email art into public/email (Designer 2, round 2:
// Shared/design/titan-emails-1212.md), from the real hat drawings
// (src/components/flair/hat-art.tsx, flair-birthday.css):
//
//   birthday-hero-<year>.png  1200 x 560, the birthday email's hero
//   hat-<year>.png            144 x 108, the hat alone (the gift block)
//   <kind>.png                96px PNG of public/art/currency/<kind>-96.webp
//                             (mail clients do not all show webp)
//
//   bun apps/web/scripts/email-art/render-email-art.ts [--out dir]
//
// Every birthday hat in @hype/contracts/flair-birthday gets both pictures. A
// new year: draw its hat, give it a FIELD colour below, run this and commit
// the two new PNGs. Same output every run (the confetti is seeded by year).
// Needs Playwright's Chromium (`bunx playwright install chromium` once).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BIRTHDAY_FLAIR } from "@hype/contracts/flair-birthday";
import { chromium, type Page } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { HatArt } from "../../src/components/flair/hat-art";

const at = process.argv.indexOf("--out");
const out =
	at > 0
		? (process.argv[at + 1] ?? "")
		: join(import.meta.dir, "../../public/email");
const web = join(import.meta.dir, "../..");

/** The hero's flat field per year (the design's table). */
const FIELD: Record<number, string> = {
	2026: "#111921",
	2027: "#111921",
	2028: "#E7B53C",
	2029: "#4BDEFF",
	2030: "#B8383B",
};
/**
 * The glow under the hat: --hat-a at 35%, white at 30% on the light fields
 * (Designer 2, 12 Dec: a hat-a glow muddies yellow and blue).
 */
const GLOW: Record<number, string> = {
	2028: "rgb(255 255 255 / 30%)",
	2029: "rgb(255 255 255 / 30%)",
};
/** Confetti size per year, 1 by default (2027's dots read 2 to 3 px on a phone). */
const PIECE_SIZE: Record<number, number> = { 2027: 1.5 };
const TEAM_RED = "#B8383B";
const TEAM_YELLOW = "#E7B53C";

/**
 * Each year's confetti, in hat units around (0, 0): the bits that year's hat
 * is drawn with (hats-birthday.tsx). `C` is the colour.
 */
const PIECES: Record<number, string[]> = {
	2026: [
		'<rect x="-1.3" y="-0.65" width="2.6" height="1.3" rx="0.3" fill="C"/>',
	],
	2027: ['<circle r="1.3" fill="C"/>', '<circle r="1" fill="C"/>'],
	2028: [
		'<path d="M-2.4 1C-1.2 -1.2 0.4 1.4 2.4 -0.8" fill="none" stroke="C" stroke-width="0.75" stroke-linecap="round"/>',
		'<path d="M-2 0.8L-1 -0.8L0 0.8L1 -0.8L2 0.8" fill="none" stroke="C" stroke-width="0.7" stroke-linecap="round" stroke-linejoin="round"/>',
	],
	2029: [star(1.4), star(1.1)],
	2030: [
		'<rect x="-1.15" y="-0.42" width="2.3" height="0.85" rx="0.42" fill="C"/>',
	],
};

/** A five-point star of radius r around (0, 0) (as hats-birthday.tsx draws). */
function star(r: number): string {
	const pts: string[] = [];
	for (let i = 0; i < 10; i += 1) {
		const radius = i % 2 === 0 ? r : r * 0.45;
		const a = (Math.PI / 5) * i - Math.PI / 2;
		pts.push(
			`${(radius * Math.cos(a)).toFixed(2)} ${(radius * Math.sin(a)).toFixed(2)}`
		);
	}
	return `<path d="M${pts.join("L")}Z" fill="C"/>`;
}

/** The hat's turn in both pictures, in degrees. */
const TILT = -8;

const css = (file: string) => readFileSync(join(web, "src", file), "utf8");
const shadeShine =
	/\.flair-hat\s*\{[^}]*--hat-shade[^}]*\}/.exec(css("flair-hats.css"))?.[0] ??
	"";
// The still frame: no motion. The 2026 hat's own falling confetti are left
// out (the hero has its own, clear of the hat, and the small hat reads cleaner
// without them), and the 2029 star's halo is white at 35% (--hat-d reads olive
// on a still).
const STYLE = `<style>
html,body{margin:0;background:transparent}
${css("flair-birthday.css")}
@layer components{${shadeShine}}
.flair-part{animation:none!important}
.flair-bday-confetti{display:none!important}
.flair-bday-glow{fill:#fff!important;fill-opacity:0.35}
svg{overflow:visible;display:block}
</style>`;

const hatSvg = (year: number) =>
	renderToStaticMarkup(createElement(HatArt, { id: `hat-birthday-${year}` }));

/**
 * The hat alone, 144 x 108: the drawing turned TILT degrees, as big as the
 * picture allows, centred across with the brim on the bottom edge. Its extent
 * comes from points along every shape (a box around the untilted drawing
 * would leave the tilted hat short of the edges).
 */
async function renderHat(page: Page, year: number): Promise<Buffer> {
	await page.setContent(
		`${STYLE}<div id="hat" style="width:144px;height:108px">${hatSvg(year)}</div>`
	);
	await page.evaluate(
		({ height, tilt, width }) => {
			const art = document.querySelector("#hat svg") as SVGSVGElement;
			const turn = document.createElementNS("http://www.w3.org/2000/svg", "g");
			turn.append(...art.childNodes);
			art.append(turn);
			const base = (turn.getScreenCTM() as DOMMatrix).inverse();
			const a = (tilt * Math.PI) / 180;
			const box = { bottom: -1e9, left: 1e9, right: -1e9, top: 1e9 };
			const shapes = turn.querySelectorAll<SVGGeometryElement>(
				"path,circle,rect,ellipse,line,polygon,polyline"
			);
			for (const shape of shapes) {
				const style = getComputedStyle(shape);
				if (style.display === "none" || shape.closest("defs,clipPath,mask")) {
					continue;
				}
				const pad =
					style.stroke === "none"
						? 0
						: Number.parseFloat(style.strokeWidth) / 2;
				const m = base.multiply(shape.getScreenCTM() as DOMMatrix);
				const length = shape.getTotalLength();
				for (let i = 0; i <= 400; i += 1) {
					const p = shape
						.getPointAtLength((length * i) / 400)
						.matrixTransform(m);
					const x = p.x * Math.cos(a) - p.y * Math.sin(a);
					const y = p.x * Math.sin(a) + p.y * Math.cos(a);
					box.left = Math.min(box.left, x - pad);
					box.right = Math.max(box.right, x + pad);
					box.top = Math.min(box.top, y - pad);
					box.bottom = Math.max(box.bottom, y + pad);
				}
			}
			const scale = Math.min(
				width / (box.right - box.left),
				height / (box.bottom - box.top)
			);
			const w = width / scale;
			const h = height / scale;
			const x = (box.left + box.right) / 2 - w / 2;
			turn.setAttribute("transform", `rotate(${tilt})`);
			art.setAttribute("viewBox", `${x} ${box.bottom - h} ${w} ${h}`);
			art.setAttribute("width", String(width));
			art.setAttribute("height", String(height));
			art.style.overflow = "hidden";
		},
		{ height: 108, tilt: TILT, width: 144 }
	);
	return page.locator("#hat").screenshot({ omitBackground: true });
}

/** Deterministic random numbers in [0, 1) (Park-Miller). */
function seeded(seed: number): () => number {
	const M = 2_147_483_647;
	let s = (seed % (M - 1)) + 1;
	return () => {
		s = (s * 48_271) % M;
		return (s - 1) / (M - 1);
	};
}

const W = 1200;
const H = 560;
const HAT_TALL = 340;
const HAT_CX = 650;
const CLEAR = 120;
/** Confetti stays this far from the picture's edges (past the 48px corners). */
const EDGE = 60;

async function renderHero(page: Page, year: number): Promise<Buffer> {
	const field = FIELD[year];
	if (!field) {
		throw new Error(
			`no FIELD colour for ${year}: add one to render-email-art.ts`
		);
	}
	const svg = hatSvg(year);
	await page.setContent(`${STYLE}
<div id="hero" class="flair-hat--birthday-${year}" style="position:relative;width:${W}px;height:${H}px;border-radius:48px;overflow:hidden;background:${field}">
<div id="glow" style="position:absolute;inset:0"></div>
<div id="hat" style="position:absolute;transform:rotate(${TILT}deg)">${svg}</div>
<div id="probe" style="display:none"></div>
</div>`);
	// The hat: HAT_TALL high, a little right of centre, turned -8 degrees.
	const hat = await page.evaluate(
		({ cx, cy, tall }) => {
			const wrap = document.getElementById("hat") as HTMLElement;
			const art = wrap.querySelector("svg") as SVGSVGElement;
			const b = art.getBBox();
			art.setAttribute("viewBox", `${b.x} ${b.y} ${b.width} ${b.height}`);
			const wide = (tall * b.width) / b.height;
			art.setAttribute("width", String(wide));
			art.setAttribute("height", String(tall));
			wrap.style.left = `${cx - wide / 2}px`;
			wrap.style.top = `${cy - tall / 2}px`;
			const r = wrap.getBoundingClientRect();
			return { bottom: r.bottom, left: r.left, right: r.right, top: r.top };
		},
		{ cx: HAT_CX, cy: H / 2, tall: HAT_TALL }
	);
	// The glow (GLOW) under the hat, gone by 45% of the width.
	await page.evaluate(
		({ colour, cx, cy, r }) => {
			(document.getElementById("glow") as HTMLElement).style.background =
				`radial-gradient(circle ${r}px at ${cx}px ${cy}px, ${colour}, transparent)`;
		},
		{
			colour:
				GLOW[year] ?? "color-mix(in oklch, var(--hat-a) 35%, transparent)",
			cx: HAT_CX,
			cy: H / 2,
			r: W * 0.45,
		}
	);
	// Confetti colours: --hat-b/c/d and the team colours, minus the field's own
	// colour and any see-through one.
	const colours = await page.evaluate(
		(list) =>
			list.filter((c) => {
				const probe = document.getElementById("probe") as HTMLElement;
				probe.style.color = c;
				return !getComputedStyle(probe).color.includes("/");
			}),
		[
			"var(--hat-b)",
			"var(--hat-c)",
			"var(--hat-d)",
			TEAM_RED,
			TEAM_YELLOW,
		].filter((c) => c.toLowerCase() !== field.toLowerCase())
	);
	const pieces = confetti(year, hat, colours);
	await page.evaluate((html) => {
		(document.getElementById("glow") as HTMLElement).insertAdjacentHTML(
			"afterend",
			html
		);
	}, pieces);
	return page.locator("#hero").screenshot({ omitBackground: true });
}

interface Box {
	bottom: number;
	left: number;
	right: number;
	top: number;
}

/** 14 to 18 pieces, 6 to 10 times the hat's size (PIECE_SIZE), clear of the hat and the edges. */
function confetti(year: number, hat: Box, colours: string[]): string {
	const random = seeded(year);
	const shapes = PIECES[year] ?? PIECES[2026] ?? [];
	const count = 14 + Math.floor(random() * 5);
	const size = PIECE_SIZE[year] ?? 1;
	const placed: { r: number; x: number; y: number }[] = [];
	const svgs: string[] = [];
	for (let tries = 0; placed.length < count && tries < 5000; tries += 1) {
		const scale = (6 + random() * 4) * size;
		const r = 1.6 * scale;
		const x = EDGE + r + random() * (W - 2 * (EDGE + r));
		const y = EDGE + r + random() * (H - 2 * (EDGE + r));
		const nearHat =
			x + r > hat.left - CLEAR &&
			x - r < hat.right + CLEAR &&
			y + r > hat.top - CLEAR &&
			y - r < hat.bottom + CLEAR;
		const crowded = placed.some(
			(p) => Math.hypot(p.x - x, p.y - y) < p.r + r + 36
		);
		if (nearHat || crowded) {
			continue;
		}
		placed.push({ r, x, y });
		const shape = shapes[Math.floor(random() * shapes.length)] ?? "";
		const colour =
			colours[Math.floor(random() * colours.length)] ?? TEAM_YELLOW;
		const turn = Math.round(random() * 360);
		svgs.push(
			`<svg style="position:absolute;left:${(x - r).toFixed(1)}px;top:${(y - r).toFixed(1)}px" width="${(2 * r).toFixed(1)}" height="${(2 * r).toFixed(1)}" viewBox="-1.6 -1.6 3.2 3.2"><g transform="rotate(${turn})">${shape.replaceAll('"C"', `"${colour}"`)}</g></svg>`
		);
	}
	if (placed.length < 14) {
		throw new Error(`only ${placed.length} confetti pieces fit for ${year}`);
	}
	return svgs.join("");
}

async function renderCurrency(page: Page, kind: string): Promise<Buffer> {
	const webp = readFileSync(
		join(web, "public/art/currency", `${kind}-96.webp`)
	);
	await page.setContent(
		`${STYLE}<img id="coin" width="96" height="96" src="data:image/webp;base64,${webp.toString("base64")}">`
	);
	return page.locator("#coin").screenshot({ omitBackground: true });
}

const browser = await chromium.launch();
try {
	const page = await browser.newPage({ deviceScaleFactor: 1 });
	page.on("pageerror", (e) => console.error(e));
	const write = (name: string, bytes: Buffer) => {
		writeFileSync(join(out, name), bytes);
		console.log(`${name}  ${(bytes.length / 1024).toFixed(1)} KB`);
	};
	// One page, one picture at a time: each render replaces the page.
	const jobs: [string, () => Promise<Buffer>][] = [
		...BIRTHDAY_FLAIR.flatMap((item): [string, () => Promise<Buffer>][] => {
			const year = item.birthday ?? 0;
			return [
				[`birthday-hero-${year}.png`, () => renderHero(page, year)],
				[`hat-${year}.png`, () => renderHat(page, year)],
			];
		}),
		...["credits", "gems", "luckycoins", "xp"].map(
			(kind): [string, () => Promise<Buffer>] => [
				`${kind}.png`,
				() => renderCurrency(page, kind),
			]
		),
	];
	await jobs.reduce(
		(done, [name, render]) =>
			done.then(async () => write(name, await render())),
		Promise.resolve()
	);
} finally {
	await browser.close();
}
