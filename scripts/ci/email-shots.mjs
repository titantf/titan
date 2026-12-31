// Full pictures of the email pages in <MAIL_IN> (scripts/ci/email-pages.ts) at
// 760 and 390 wide, light and dark, as <SHOT_OUT>/<kind>-<width>-<theme>.png.
// hints.txt names each picture that did not load and each page wider than the
// screen. Run by .github/workflows/email-shots.yml.
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script; the repo never does
import { chromium } from "playwright-core";

const from = resolve(process.env.MAIL_IN ?? "mail");
const out = resolve(process.env.SHOT_OUT ?? "shots");
mkdirSync(out, { recursive: true });

const pages = readdirSync(from).filter((file) => file.endsWith(".html"));
const looks = [760, 390].flatMap((width) =>
	["light", "dark"].map((theme) => ({ theme, width }))
);
const hints = [];

const browser = await chromium.launch();
await Promise.all(
	looks.map(async ({ theme, width }) => {
		const context = await browser.newContext({
			colorScheme: theme,
			deviceScaleFactor: width < 600 ? 2 : 1,
			isMobile: width < 600,
			viewport: { height: 900, width },
		});
		const page = await context.newPage();
		for (const file of pages) {
			const name = `${file.replace(".html", "")}-${width}-${theme}`;
			await page.goto(pathToFileURL(join(from, file)).href, {
				waitUntil: "load",
			});
			const found = await page.evaluate(() => ({
				broken: [...document.images]
					.filter((img) => img.checkVisibility() && img.naturalWidth === 0)
					.map((img) => img.src),
				wide: document.documentElement.scrollWidth - window.innerWidth,
			}));
			hints.push(...found.broken.map((src) => `${name}: no picture ${src}`));
			if (found.wide > 0) {
				hints.push(`${name}: ${found.wide} px wider than the screen`);
			}
			await page.screenshot({
				fullPage: true,
				path: join(out, `${name}.png`),
			});
		}
		await context.close();
	})
);
await browser.close();

writeFileSync(join(out, "hints.txt"), `${hints.sort().join("\n")}\n`);
copyFileSync(join(from, "subjects.txt"), join(out, "subjects.txt"));
console.log(`${pages.length} emails, ${hints.length} hints`);
