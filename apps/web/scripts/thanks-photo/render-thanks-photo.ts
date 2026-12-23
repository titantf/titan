// Takes the ready-made group photo of /thanks (#1471): everyone from
// components/thanks/guests.ts in full detail in the page's own 3D scene, so
// opening the page needs no 3D. Writes, under --out <dir>:
//
//   group-<size>.png              for review
//   group-<size>[-small].avif     for apps/web/public/art/thanks, and the
//   group-<size>[-small].webp     same as .webp
//   photo.json                    who stands where and as which class
//   looks.json                    what everyone wears, for the 3D view; both
//                                 for apps/web/src/components/thanks, laid
//                                 out by Biome
//
// After a new shoot, raise SHOT in group-photo.tsx: browsers keep the
// pictures.
//
// Shoot again when the guest list or the scene changes. The models and what
// each guest wore come from titan.tf, so this runs on GitHub Actions:
//   gh workflow run thanks-photo.yml -f mode=shoot
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { build, serve } from "bun";
import sharp from "sharp";

import type { PhotoPage, Still } from "./photo-page";

const SITE = "https://titan.tf";
/** What the page may read through this server: the models and the looks. */
const REMOTE = ["/assets/tf/", "/api/worn-look/players/"];
const LOAD_MS = 15 * 60_000;
/** Drawn at 2x. Shapes: `.thx-stage` in thanks.css. */
const SIZES = {
	desktop: { height: 640, small: 1280, width: 1280 },
	phone: { height: 750, small: 780, width: 600 },
} as const;

const args = process.argv.slice(2);
const out = args[args.indexOf("--out") + 1] ?? "photo";
mkdirSync(out, { recursive: true });

const built = await build({
	entrypoints: [join(import.meta.dir, "render-thanks-photo-page.ts")],
	minify: true,
	target: "browser",
});
if (!built.success) {
	console.error(built.logs.join("\n"));
	process.exit(1);
}
const code = await built.outputs[0]?.text();

const HTML = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#0b1628}
canvas{display:block;width:160px;height:80px;background:
radial-gradient(70% 45% at 50% 22%,rgb(61 180 242/.2),transparent 75%),
linear-gradient(180deg,#14304f 0%,#0b1628 60%)}
</style><canvas></canvas><script type="module" src="/page.js"></script>`;

const server = serve({
	fetch: async (req) => {
		const { pathname, search } = new URL(req.url);
		if (REMOTE.some((path) => pathname.startsWith(path))) {
			const answer = await fetch(`${SITE}${pathname}${search}`, {
				headers: { "user-agent": "titan-thanks-photo/1.0" },
			});
			if (!answer.ok) {
				console.error(`${pathname}: HTTP ${answer.status}`);
			}
			return new Response(await answer.arrayBuffer(), {
				headers: {
					"content-type":
						answer.headers.get("content-type") ?? "application/octet-stream",
				},
				status: answer.status,
			});
		}
		if (pathname === "/page.js") {
			return new Response(code, {
				headers: { "content-type": "text/javascript" },
			});
		}
		return new Response(HTML, { headers: { "content-type": "text/html" } });
	},
	hostname: "127.0.0.1",
	idleTimeout: 120,
	port: 0,
});

const browser = await chromium.launch({
	args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
	const page = await browser.newPage({
		deviceScaleFactor: 2,
		viewport: { height: 900, width: 1400 },
	});
	page.setDefaultTimeout(LOAD_MS);
	page.on("pageerror", (e) => console.error(e));
	await page.goto(`http://127.0.0.1:${server.port}/`);
	await page.waitForFunction("window.gathered || window.failed");
	const { failed, gathered } = await page.evaluate(() => {
		const from = window as unknown as PhotoPage;
		return { failed: from.failed, gathered: from.gathered };
	});
	if (failed || !gathered || gathered.missing.length > 0) {
		throw new Error(failed ?? `not in: ${gathered?.missing.join(", ")}`);
	}
	console.log(`${gathered.looks.length} guests are in`);
	const worn = {
		// Three numbers an item, as group-scene.tsx reads them.
		cosmetics: gathered.looks.map(({ cosmetics }) =>
			cosmetics.flatMap(({ defindex, paint = -1, style = -1 }) => [
				defindex,
				paint,
				style,
			])
		),
		teams: gathered.looks.map(({ team }) => team),
	};
	writeFileSync(join(out, "looks.json"), JSON.stringify(worn));
	await page.evaluate("window.cheer()");

	const photo: Record<string, unknown> = {};
	const shoot = async (
		size: string,
		{ height, small, width }: (typeof SIZES)[keyof typeof SIZES]
	) => {
		const still = (await page.evaluate(
			`window.still(${width}, ${height})`
		)) as Still;
		const png = await page.locator("canvas").screenshot({ timeout: LOAD_MS });
		writeFileSync(join(out, `group-${size}.png`), png);
		await Promise.all(
			(
				[
					["", width * 2],
					["-small", small],
				] as const
			).flatMap(([suffix, to]) => {
				const file = join(out, `group-${size}${suffix}`);
				const picture = sharp(png).resize({ width: to });
				return [
					picture
						.clone()
						.avif({ effort: 6, quality: 60 })
						.toFile(`${file}.avif`),
					picture
						.clone()
						.webp({ effort: 6, quality: 80 })
						.toFile(`${file}.webp`),
				];
			})
		);
		photo.classes = still.guests.map((guest) => guest.cls);
		photo[size] = still.guests.map(({ tall, x, y }) => [x, y, tall]);
		const cut = still.guests.filter(
			({ tall, x, y }) => x < 0.01 || x > 0.99 || y < 0 || y + tall > 1
		).length;
		console.log(`${size}: ${width * 2}x${height * 2}, ${cut} cut off`);
	};
	for (const [size, shape] of Object.entries(SIZES)) {
		// biome-ignore lint/performance/noAwaitInLoops: one page with one canvas, so one size at a time
		await shoot(size, shape);
	}
	writeFileSync(join(out, "photo.json"), JSON.stringify(photo));
} finally {
	await browser.close();
	server.stop(true);
}
