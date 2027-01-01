// The pictures on the sections' share cards (#1786), taken again from the live
// site after a redesign: each page's real interface, signed out, set on the
// stage of section-stage.mjs. Run by .github/workflows/section-shots.yml in
// the Playwright image; writes `<name>.webp` (for apps/web/public/og/sections)
// and `raw/<name>.png` (the page as it was shot) to SHOT_OUT.
//
// SHOT_SECTIONS: names from SECTIONS split by spaces; empty is all of them.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs both next to this script in the Playwright image; the repo never does
import { chromium } from "playwright-core";
// biome-ignore lint/correctness/noUndeclaredDependencies: see above
import sharp from "sharp";

import { STAGE, stagePage } from "./section-stage.mjs";

const SITE = "https://titan.tf";
const SETTLE_MS = 6000;
/** How many pages load at once: the 3D ones share the runner's processor. */
const AT_ONCE = 3;

const VILLAGE_VANGUARD = /Village Vanguard/;
const SPACES = /\s+/;

/** Pictures lower down a list come in a little after the page. */
const pause = (page) => page.waitForTimeout(4000);

/** "5 servers, 3 playing" and who sponsors a server would be old news. */
const hidePlayersNow = async (page) => {
	await pause(page);
	await page.evaluate(() => {
		const list = document.querySelector('[aria-labelledby="servers-title"]');
		for (const line of list?.querySelectorAll("p") ?? []) {
			if (line.textContent.includes(" playing")) {
				line.style.display = "none";
			}
		}
		for (const chip of list?.querySelectorAll("a, div, span, button") ?? []) {
			if (chip.textContent.trim().startsWith("Sponsored by")) {
				chip.style.display = "none";
			}
		}
	});
};

/** "Ends in 2 d" and "Arrives in 3 days" would be wrong by next week. */
const hideOfferDates = async (page) => {
	await pause(page);
	await page.evaluate(() => {
		for (const line of document.querySelectorAll(
			'[aria-labelledby="limited-offers-title"] p'
		)) {
			const text = line.textContent.trim();
			if (text.startsWith("Arrives in") || text.startsWith("Ends in")) {
				line.style.display = "none";
			}
		}
	});
};

/** /inventory asks to sign in: the items of the Leaderboards' first player. */
const openTopInventory = async (page) => {
	const profile = await page
		.locator('main .podium a[href^="/u/"]')
		.first()
		.getAttribute("href");
	const player = profile.replace("/u/", "");
	await page.goto(`${SITE}/u/${player}/inventory`, {
		timeout: 60_000,
		waitUntil: "domcontentloaded",
	});
	await page.waitForTimeout(SETTLE_MS);
	// One tile per item, not a row of the same one.
	await page.getByRole("switch", { name: "Group same items" }).click();
	await pause(page);
};

/**
 * Per picture: the page, what to do before the shot (`steps`, with the page),
 * the part of the page to show (`from`, else all of `main`: its top left corner is
 * the window's; `pad` px around it; `top` is a selector further down whose top
 * edge is taken instead), and where the window stands (`place`).
 */
const SECTIONS = {
	activity: {
		pad: 8,
		path: "/activity",
		top: 'main section[aria-label="Posts"]',
	},
	arcade: { path: "/arcade", top: "main .tf-teaser" },
	battlepass: { path: "/battlepass", place: { width: 800 } },
	calendar: { path: "/events/seasonal", top: "main h1" },
	contracts: { path: "/contracts", top: 'main ul[aria-label="Contracts"]' },
	downloads: { path: "/downloads", place: { width: 900 } },
	forum: { path: "/forum/archive" },
	giveaways: { path: "/arcade/giveaways" },
	guilds: { path: "/guilds", top: '[aria-labelledby="guild-board"]' },
	inventory: {
		// Right below the line with the number of items.
		pad: 6,
		path: "/leaderboards/career",
		steps: openTopInventory,
		top: 'main [data-long-list="tiles"]',
	},
	items: { path: "/items", top: '[aria-labelledby="catalog-results-title"]' },
	leaderboards: { pad: 8, path: "/leaderboards/career", top: "main .podium" },
	loadout: { path: "/loadout" },
	maps: { path: "/maps", top: '[aria-labelledby="new-maps-title"]' },
	market: {
		path: "/market",
		steps: hideOfferDates,
		top: '[aria-labelledby="limited-offers-title"]',
	},
	outpost: {
		pad: 4,
		path: "/outpost",
		top: 'section[aria-label="The Outpost"] .space-y-4',
	},
	servers: {
		path: "/servers",
		// Large enough that the player counts are past the card's edge.
		place: { width: 1190 },
		steps: hidePlayersNow,
		top: '[aria-labelledby="servers-title"]',
	},
	shop: { path: "/shop", top: '[aria-labelledby="shop-deals"]' },
	stats: { path: "/stats", top: 'main section:has(h2:text-is("General"))' },
	"studio-film": {
		from: "main .grid.gap-5",
		path: "/studio/film",
		steps: async (page) => {
			// The merc, his set and his moves come in after the page itself.
			await page.waitForTimeout(20_000);
			// One step back: his head clears the camera buttons on the picture.
			await page.getByRole("button", { name: "Zoom out" }).click();
			await page.waitForTimeout(4000);
		},
	},
	"studio-hud": {
		from: "main .grid.gap-5",
		path: "/studio/hud",
		steps: (page) => page.waitForTimeout(6000),
	},
	"studio-missions": {
		from: "main .grid.gap-6",
		path: "/studio/missions",
		// A full mission of the game's own, with many kinds of robots.
		steps: async (page) => {
			await page.getByRole("button", { exact: true, name: "New" }).click();
			await page.getByRole("button", { name: VILLAGE_VANGUARD }).click();
			await page.waitForTimeout(6000);
		},
		// The waves, not the row of files and "Sign in to save" above them.
		top: 'main button[aria-label="Undo"]',
	},
	theme: { path: "/theme" },
	"weapon-votes": { path: "/workshop/balance" },
	weapons: { path: "/weapons" },
	// The most viewed work that is in the game, not whatever was sent in last.
	workshop: { path: "/workshop?statuses=accepted&sort=popular" },
};

const VIEW = { height: 900, width: 1280 };
const PAD = 20;

const out = process.env.SHOT_OUT || "shots";
const asked = (process.env.SHOT_SECTIONS ?? "").split(SPACES).filter(Boolean);
const names = asked.length > 0 ? asked : Object.keys(SECTIONS);
for (const name of names) {
	if (!Object.hasOwn(SECTIONS, name)) {
		console.error(`no section "${name}" (${Object.keys(SECTIONS).join(", ")})`);
		process.exit(64);
	}
}
mkdirSync(join(out, "raw"), { recursive: true });

const browser = await chromium.launch({
	args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

/** Where an element is on the page, once it has stopped moving. */
async function settledBox(page, selector, path) {
	const element = page.locator(selector).first();
	let last = "";
	for (let tries = 0; tries < 20; tries += 1) {
		const box = await element.boundingBox();
		if (!box) {
			throw new Error(`"${selector}" is not on ${path}`);
		}
		box.y += await page.evaluate(() => scrollY);
		if (JSON.stringify(box) === last) {
			return box;
		}
		last = JSON.stringify(box);
		await page.waitForTimeout(500);
	}
	throw new Error(`"${selector}" does not stay in place on ${path}`);
}

/** The page's interface as a PNG, from `from` to the window's right and bottom. */
async function shootPage(name, { from = "main", pad = PAD, path, steps, top }) {
	const context = await browser.newContext({
		colorScheme: "dark",
		deviceScaleFactor: 2,
		// No falling snow over the picture, and nothing half way in a fade.
		reducedMotion: "reduce",
		viewport: VIEW,
	});
	try {
		await context.addInitScript(() => localStorage.setItem("theme", "dark"));
		const page = await context.newPage();
		await page.goto(`${SITE}${path}`, {
			timeout: 60_000,
			waitUntil: "domcontentloaded",
		});
		await page.waitForTimeout(SETTLE_MS);
		await (steps ?? pause)(page);
		// The cards stay up all year: no snow caps and no garlands on them.
		await page.evaluate(() => {
			document.documentElement.removeAttribute("data-season");
		});
		await page.addStyleTag({
			content: `[data-season-decor] { display: none !important; }
				.corner-float, .rail { visibility: hidden !important; }
				body { padding-bottom: 100vh !important; }`,
		});
		const box = await settledBox(page, from, path);
		const start = top ? await settledBox(page, top, path) : box;
		// All of the page has its own margin at the side.
		const side = from === "main" ? 0 : pad;
		const x = Math.max(0, box.x - side);
		await page.evaluate((y) => scrollTo(0, y), Math.max(0, start.y - pad));
		await page.waitForTimeout(1500);
		// Taller than the card shows: the stage cuts it.
		const shot = await page.screenshot({
			clip: {
				height: VIEW.height,
				width: Math.min(VIEW.width - x, box.width + 2 * side),
				x,
				y: 0,
			},
		});
		writeFileSync(join(out, "raw", `${name}.png`), shot);
		return shot;
	} finally {
		await context.close();
	}
}

/** The shot on the stage, drawn at twice the size and brought down, so small text stays sharp. */
async function setStage(name, shot, place) {
	const context = await browser.newContext({
		deviceScaleFactor: 2,
		viewport: STAGE,
	});
	const page = await context.newPage();
	await page.setContent(
		stagePage(`data:image/png;base64,${shot.toString("base64")}`, place),
		{ waitUntil: "load" }
	);
	const card = await page.screenshot();
	await context.close();
	await sharp(card)
		.resize(STAGE)
		.webp({ effort: 6, quality: 90, smartSubsample: true })
		.toFile(join(out, `${name}.webp`));
}

const waiting = [...names];
let failed = 0;
async function work() {
	for (let name = waiting.shift(); name; name = waiting.shift()) {
		const started = Date.now();
		try {
			const section = SECTIONS[name];
			await setStage(name, await shootPage(name, section), section.place);
			console.log(
				`${name}: done in ${Math.round((Date.now() - started) / 1000)} s`
			);
		} catch (error) {
			failed += 1;
			console.error(`${name}: failed (${String(error).slice(0, 300)})`);
		}
	}
}
await Promise.all(Array.from({ length: AT_ONCE }, work));
await browser.close();
process.exit(failed > 0 ? 1 : 0);
