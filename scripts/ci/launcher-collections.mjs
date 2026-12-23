// Collections in the released Titan Launcher (#1542), with the live packs: gets
// one part of Freak Fortress, expects the other half to be suggested once, gets
// the rest and expects that only the missing part is downloaded. Pictures of
// every state, light and dark. Runs after launcher-shots.mjs in the open
// launcher, on a throwaway machine (.github/workflows/launcher-shots.yml).
import { writeFile } from "node:fs/promises";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script; the repo never does
import { chromium } from "playwright-core";

const OUT = process.env.SHOT_OUT ?? "shots";
const PAGE = "downloads/collection-freak-fortress";
const NAME = "Freak Fortress";
const FIRST = "mode-ff2";
const REST = "mode-vsh";
const INSTALL_MS = 600_000;
const SETTLE_MS = 5000;
const SIZE = { height: 860, width: 1180 };

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const expect = (holds, what) => {
	if (!holds) {
		throw new Error(`not so: ${what}`);
	}
	console.log(`::notice::${what}`);
};

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const main = browser
	.contexts()
	.flatMap((context) => context.pages())
	.find((page) => new URL(page.url()).hostname === "tauri.localhost");

const invoke = (command, args) =>
	main.evaluate(
		([name, input]) => window.__TAURI_INTERNALS__.invoke(name, input),
		[command, args]
	);

/** The installed packs by key, as the launcher has them on disk. */
async function installed() {
	const { packs } = await invoke("list_content_packs");
	return new Map(
		packs.filter((pack) => pack.local).map((pack) => [pack.key, pack.local])
	);
}

async function open(hash, theme) {
	await invoke("update_settings", { patch: { appearance: theme } });
	await main.evaluate(
		([next, appearance]) => {
			localStorage.setItem("theme", appearance);
			localStorage.setItem("seasonal-effects", "off");
			location.hash = next;
			setTimeout(() => location.reload(), 50);
		},
		[hash, theme]
	);
	await sleep(SETTLE_MS);
}

async function shoot(file) {
	const cdp = await main.context().newCDPSession(main);
	await cdp.send("Emulation.setDeviceMetricsOverride", {
		...SIZE,
		deviceScaleFactor: 2,
		mobile: false,
	});
	await sleep(1500);
	const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
	await writeFile(`${OUT}/${file}.png`, Buffer.from(data, "base64"));
	await cdp.send("Emulation.clearDeviceMetricsOverride");
	await cdp.detach();
}

/** The page in both themes; ends in the dark one. */
async function both(hash, name, ready) {
	for (const theme of ["light", "dark"]) {
		// biome-ignore lint/performance/noAwaitInLoops: one window, one theme at a time
		await open(hash, theme);
		await ready().waitFor();
		await shoot(`collections-${name}-${theme}`);
	}
}

async function untilInstalled(key) {
	const end = Date.now() + INSTALL_MS;
	while (Date.now() < end) {
		// biome-ignore lint/performance/noAwaitInLoops: asks again until it is there
		const now = await installed();
		if (now.has(key)) {
			await sleep(SETTLE_MS);
			return now;
		}
		await sleep(1000);
	}
	throw new Error(`${key} was not installed in time`);
}

const button = (name) => main.getByRole("button", { exact: true, name });
const inside = () => main.getByRole("region", { name: "What's inside" });
const modes = () => main.getByRole("region", { name: "Game modes" });
const suggestion = () =>
	main.getByRole("region", { name: `Suggestion for ${NAME}` });

const { collections } = await invoke("list_content_packs");
expect(
	collections.length > 0,
	`the live site sends the launcher: ${collections.map((c) => c.name).join(", ")}`
);
expect((await installed()).size === 0, "no pack is installed at the start");

await both("downloads", "list", () => modes().getByText("Collection").first());
await both(PAGE, "not-installed", () => button("Install"));

await button(`${NAME}: install`).click();
const partly = await untilInstalled(FIRST);
expect(
	partly.size === 1,
	`one part by itself installs only that part (${partly.get(FIRST).fileCount} files)`
);
await both(PAGE, "partly", () => button("Get the rest"));

await both("downloads", "suggestion", suggestion);
const text = await suggestion().innerText();
expect(text.includes(NAME), `suggests: ${text.replaceAll(/\s+/gu, " ")}`);
await suggestion()
	.getByRole("button", { name: "Don't suggest this again" })
	.click();
await open("downloads", "dark");
await modes().getByText("1 of 2 installed").waitFor();
expect((await suggestion().count()) === 0, "closed once, not suggested again");

await open(PAGE, "dark");
await button("Get the rest").click();
const all = await untilInstalled(REST);
expect(
	all.size === 2 &&
		JSON.stringify(all.get(FIRST)) === JSON.stringify(partly.get(FIRST)),
	`Get the rest installs only the missing part (${all.get(REST).fileCount} files), the first one stays as it was`
);
await both(PAGE, "installed", () =>
	inside().getByText("Installed", { exact: true }).nth(1)
);
expect(
	(await button("Install").count()) === 0 &&
		(await button(`${NAME}: install`).count()) === 0,
	"nothing offers a second install"
);
await browser.close();
