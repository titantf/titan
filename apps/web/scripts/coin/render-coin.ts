// Renders the currency pictures (credits, luckycoins, gems) from the 3D
// scene (src/components/core/coin/coin-scene.js) into public/art/currency:
//
//   <kind>.webp          512px still (the master; items use it too)
//   <kind>-96.webp       96px still (CurrencyIcon, next to amounts)
//   <kind>-spin-64.webp  one spin loop, 36 frames of 64px (coin.css)
//
//   bun apps/web/scripts/coin/render-coin.ts [--out dir]
//
// Run it after changing a look (GOLD, ENAMEL, GEM, a mark, the lighting) so
// the small coins match the live one. It bundles render-coin-page.ts, opens
// it in headless Chromium (Playwright's, `bunx playwright install chromium`
// once) and writes the files it hands back. If the frame count changes,
// change coin.css to match (coin.test.ts checks it).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { build, serve } from "bun";

const at = process.argv.indexOf("--out");
const out =
	at > 0
		? (process.argv[at + 1] ?? "")
		: join(import.meta.dir, "../../public/art/currency");

const built = await build({
	entrypoints: [join(import.meta.dir, "render-coin-page.ts")],
	minify: true,
	target: "browser",
});
if (!built.success) {
	console.error(built.logs.join("\n"));
	process.exit(1);
}
const code = await built.outputs[0]?.text();
const server = serve({
	fetch: (req) =>
		new URL(req.url).pathname === "/coin.js"
			? new Response(code, { headers: { "content-type": "text/javascript" } })
			: new Response(
					'<!doctype html><meta charset="utf-8"><script type="module" src="/coin.js"></script>',
					{ headers: { "content-type": "text/html" } }
				),
	hostname: "127.0.0.1",
	port: 0,
});

const browser = await chromium.launch({
	args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
	const page = await browser.newPage();
	page.on("pageerror", (e) => console.error(e));
	await page.goto(`http://127.0.0.1:${server.port}/`);
	await page.waitForFunction("window.coinPictures", null, { timeout: 120_000 });
	const pictures = (await page.evaluate("window.coinPictures")) as Record<
		string,
		string
	>;
	mkdirSync(out, { recursive: true });
	for (const [name, url] of Object.entries(pictures)) {
		const bytes = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
		writeFileSync(join(out, name), bytes);
		console.log(`${name}  ${(bytes.length / 1024).toFixed(1)} KB`);
	}
} finally {
	await browser.close();
	server.stop();
}
