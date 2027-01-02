// Draws the pictures in the dropdowns of the loadout picker (#7074), for
// apps/web/public/art: what Halloween footprints look like, and an item in
// each of its styles.
//
//   bun apps/web/scripts/picker-art/render-picker-art.ts spells --fx <dir> --out <dir>
//   bun apps/web/scripts/picker-art/render-picker-art.ts styles --out <dir> [ids]
//
// `spells` takes the fire that tools/tf-assets/spell_fx.py made. `styles` draws
// every item with styles whose models differ, or only those named, and writes
// style-pictures.json for apps/web/src/components/tf2 with them: commit both.
// The models come from titan.tf, so this runs on GitHub Actions:
//   gh workflow run item-art.yml -f styles=true -f items=""
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
	LOADOUT_SPELLS,
	type LoadoutSpell,
} from "@hype/contracts/tf2-creations/spells";
import {
	type CatalogEntry,
	type ClassCatalog,
	TEAM_IDS,
	TF_CLASSES,
} from "@hype/tf-stage";
import { chromium, type Page } from "@playwright/test";
import { build, file, serve } from "bun";

import {
	footprintStill,
	HORSESHOES,
	TEAM_FOOTPRINTS,
} from "../../src/components/tf2/spell-files";
import {
	type StylePictures,
	styleLooks,
	styleSheet,
} from "../../src/components/tf2/style-looks";
import KNOWN from "../../src/components/tf2/style-pictures.json";
import type { PickerPage, StyleSheets } from "./picker-page";

const SITE = "https://titan.tf";
const AGENT = { headers: { "user-agent": "titan-picker-art/1.0" } };
/** The sprites of the site's own effects, which the footprints burn with. */
const SPRITES = "/assets/tf2/fx-all/fx/tex/";
/** As the still of an Unusual effect. */
const FOOTPRINT = { height: 128, quality: 0.8, width: 224 };
/** The picture in a phone's drawer, twice as sharp. */
const STYLE = { height: 96, quality: 0.8, width: 168 };
const FOOTPRINTS = 1005;
/** Team Spirit Footprints, as TF2 sets them (c_tf_player.cpp). */
const TEAM_FIRE = { blu: 2_192_591, red: 12_073_019 };

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		fx: { type: "string" },
		out: { default: "picker-art", type: "string" },
	},
});
const [task, ...ids] = positionals;
if (!(task === "styles" || (task === "spells" && values.fx))) {
	throw new Error("say what to draw: spells --fx <dir>, or styles");
}

const failures: string[] = [];

/** Writes a picture where the site finds it, under <out> for public/art. */
function save(path: string, picture: string) {
	writeFileSync(
		join(values.out, path.replace("/art/", "")),
		Buffer.from(picture, "base64")
	);
}

/** Every picture of a spell's footprints, with the fire it has. */
function firesOf(spell: LoadoutSpell) {
	if (spell.value === TEAM_FOOTPRINTS) {
		return TEAM_IDS.map((team) => ({
			colour: TEAM_FIRE[team],
			effect: TEAM_FOOTPRINTS,
			path: footprintStill(spell, team),
		}));
	}
	const own = spell.value === HORSESHOES;
	return [
		{
			colour: own ? null : spell.value,
			effect: own ? HORSESHOES : TEAM_FOOTPRINTS,
			path: footprintStill(spell, "red"),
		},
	];
}

async function drawSpells(page: Page) {
	mkdirSync(join(values.out, "spells"), { recursive: true });
	const fires = LOADOUT_SPELLS.filter(
		({ attribute }) => attribute === FOOTPRINTS
	).flatMap(firesOf);
	for (const { colour, effect, path } of fires) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one picture at a time on the runner's processor
			const picture = await page.evaluate(
				(want) => (window as unknown as PickerPage).footprints(want),
				{ ...FOOTPRINT, colour, effect }
			);
			if (!picture) {
				throw new Error("it draws nothing");
			}
			save(path, picture);
		} catch (e) {
			failures.push(`${path}: ${(e as Error).message}`);
		}
	}
	console.log(`${fires.length - failures.length} of ${fires.length} drawn`);
}

interface Styled {
	entry: CatalogEntry;
	id: string;
	models: string[];
}

/** Every item with styles of its own model, as the first class that has it
 * wears it. */
async function styledItems(): Promise<Styled[]> {
	const items = new Map<string, CatalogEntry>();
	for (const cls of TF_CLASSES) {
		// biome-ignore lint/performance/noAwaitInLoops: nine files, one after the other
		const answer = await fetch(
			`${SITE}/api/tf2-data/files/items-${cls}.json`,
			AGENT
		);
		if (!answer.ok) {
			throw new Error(`the items of ${cls}: HTTP ${answer.status}`);
		}
		const catalog = (await answer.json()) as ClassCatalog;
		for (const [id, entry] of Object.entries(catalog.items)) {
			if (entry.st && !entry.nm && !items.has(id)) {
				items.set(id, entry);
			}
		}
	}
	return [...items].flatMap(([id, entry]) => {
		const models = styleLooks(entry).flatMap(({ model }) => model ?? []);
		const all = models.length === styleLooks(entry).length;
		return all && new Set(models).size > 1 ? [{ entry, id, models }] : [];
	});
}

function saveSheets(id: string, team: "blu" | "red", sheets: StyleSheets) {
	save(styleSheet(id, team, false), sheets.plain);
	if (sheets.paint) {
		save(styleSheet(id, team, true), sheets.paint);
	}
}

/** Draws one item; undefined when its styles cannot be told apart. */
async function drawItem(
	page: Page,
	{ entry, id, models }: Styled
): Promise<StylePictures | undefined> {
	const { blu, red, tell } = await page.evaluate(
		(want) => (window as unknown as PickerPage).styles(want),
		{ ...STYLE, models, painted: entry.p === 1 }
	);
	if (!tell) {
		console.log(`${id} ${entry.n}: its styles look the same`);
		return;
	}
	saveSheets(id, "red", red);
	if (blu) {
		saveSheets(id, "blu", blu);
	}
	return {
		...(blu && { blu: true }),
		...(red.paint && { paint: true }),
		styles: models.length,
	};
}

function writeList(pictures: ReadonlyMap<string, StylePictures>) {
	const lines = [...pictures]
		.sort(([a], [b]) => Number(a) - Number(b))
		.map(([id, has]) => {
			const facts = Object.entries(has).map(([key, is]) => `"${key}": ${is}`);
			return `  "${id}": { ${facts.join(", ")} }`;
		});
	writeFileSync(
		join(values.out, "style-pictures.json"),
		lines.length > 0 ? `{\n${lines.join(",\n")}\n}\n` : "{}\n"
	);
}

async function drawStyles(page: Page) {
	mkdirSync(join(values.out, "styles"), { recursive: true });
	const items = await styledItems();
	const wanted = items.filter(({ id }) => ids.length === 0 || ids.includes(id));
	if (wanted.length === 0) {
		throw new Error(`no item with styles among: ${ids.join(" ")}`);
	}
	const known = new Map<string, StylePictures>(Object.entries(KNOWN));
	const pictures = new Map(
		[...known].filter(([id]) => items.some((item) => item.id === id))
	);
	let drawn = 0;
	for (const item of wanted) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one item at a time on the runner's processor
			const has = await drawItem(page, item);
			pictures.delete(item.id);
			if (has) {
				pictures.set(item.id, has);
				drawn += 1;
			}
		} catch (e) {
			failures.push(`${item.id} ${item.entry.n}: ${(e as Error).message}`);
		}
		// After each: a run that is out of time leaves a list that fits.
		writeList(pictures);
	}
	console.log(`${drawn} of ${wanted.length} items drawn`);
}

const built = await build({
	entrypoints: [join(import.meta.dir, "render-picker-art-page.ts")],
	minify: true,
	target: "browser",
});
if (!built.success) {
	console.error(built.logs.join("\n"));
	process.exit(1);
}
const code = await built.outputs[0]?.text();

/** A file of titan.tf, kept by the page: both teams wear the same model. */
async function fromSite(path: string): Promise<Response> {
	const answer = await fetch(`${SITE}${path}`, AGENT);
	return new Response(await answer.arrayBuffer(), {
		headers: {
			"cache-control": "max-age=3600",
			"content-type":
				answer.headers.get("content-type") ?? "application/octet-stream",
		},
		status: answer.status,
	});
}

const FOOTPRINT_FILE = /^\/footprints\/fx\/(\d+\.json)$/;
const SITE_FILE = /^\/(assets|api\/tf2-data\/files)\//;
const FOOTPRINT_SPRITE = /^\/footprints\/fx\/tex\/([\w.-]+)$/;

const server = serve({
	fetch: (req) => {
		const { pathname, search } = new URL(req.url);
		const [, effect] = FOOTPRINT_FILE.exec(pathname) ?? [];
		if (effect && values.fx) {
			return new Response(file(join(values.fx, "fx", effect)));
		}
		const [, sprite] = FOOTPRINT_SPRITE.exec(pathname) ?? [];
		if (sprite) {
			return fromSite(`${SPRITES}${sprite}`);
		}
		if (SITE_FILE.test(pathname)) {
			return fromSite(`${pathname}${search}`);
		}
		return pathname === "/page.js"
			? new Response(code, { headers: { "content-type": "text/javascript" } })
			: new Response('<script type="module" src="/page.js"></script>', {
					headers: { "content-type": "text/html" },
				});
	},
	hostname: "127.0.0.1",
	idleTimeout: 120,
	port: 0,
});
const browser = await chromium.launch({
	args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
	const page = await browser.newPage();
	await page.goto(`http://127.0.0.1:${server.port}/`);
	await page.waitForFunction("window.ready");
	await (task === "spells" ? drawSpells(page) : drawStyles(page));
} finally {
	await browser.close();
	server.stop(true);
}
if (failures.length > 0) {
	console.error(failures.join("\n"));
	process.exit(1);
}
