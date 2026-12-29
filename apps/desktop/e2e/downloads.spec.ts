// Downloads page against the browser mock (`?mock=` scenarios in src/lib/mock.ts):
// bulk installs, sections, Cancel all and empty or blocked states.
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations } from "./helpers";

const playShots = process.env.PLAY_SHOTS;

const shot = async (page: Page, name: string) => {
	if (playShots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.waitForTimeout(150);
		await page.screenshot({ path: `${playShots}/1928-${name}.png` });
	}
};

test.describe("downloads", () => {
	test("sidebar uses Downloads and legacy #content hash still opens it", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		const navButton = page.getByRole("button", {
			exact: true,
			name: "Downloads",
		});
		await expect(navButton).toBeVisible();
		await expect(navButton).toHaveAttribute("aria-current", "page");
		await expect(
			page.getByRole("button", { exact: true, name: "Content" })
		).toHaveCount(0);
		await expect(
			page.getByRole("heading", { level: 1, name: "Downloads" })
		).toBeVisible();
	});

	test("a section can be installed while auto-update runs, with no BUSY toast", async ({
		page,
	}) => {
		// Default mock: auto-update starts installing `core` on launch.
		await open(page, "content");
		const core = page.getByRole("progressbar", { name: /Titan Core/u });
		await expect(core).toBeVisible();
		// The running pack is not offered again.
		await expect(page.getByRole("button", { name: /^Titan: /u })).toHaveCount(
			0
		);
		// Progress bars are named (axe aria-progressbar-name).
		expect(await seriousViolations(page)).toEqual([]);
		await page.getByRole("button", { name: "Maps: Install all (1)" }).click();
		await expect(
			page.getByRole("progressbar", { name: /Titan Maps/u })
		).toBeVisible();
		await expect(page.getByText("Installing 2 packs")).toBeVisible();
		await expect(page.getByText(/already in progress/u)).toHaveCount(0);
	});

	test("Cancel all stops the running pack and the rest of the queue", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		await page.getByRole("button", { name: "Titan: Update all (1)" }).click();
		await page.getByRole("button", { name: "Maps: Install all (1)" }).click();
		await expect(
			page.getByRole("progressbar", { name: /Titan Core/u })
		).toBeVisible();
		await expect(
			page.getByRole("progressbar", { name: "Titan Maps: Waiting" })
		).toBeVisible();
		const cancelAll = page.getByRole("button", {
			exact: true,
			name: "Cancel all",
		});
		await cancelAll.click();
		await expect(cancelAll).toBeHidden({ timeout: 10_000 });
		// Titan Maps was queued behind Titan Core and never started.
		await expect(
			page.getByRole("progressbar", { name: /Titan Maps/u })
		).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: "Titan: Update all (1)" })
		).toBeEnabled();
		await expect(
			page.getByRole("button", { name: "Maps: Install all (1)" })
		).toBeEnabled();
	});

	test("a waiting pack leaves the queue by its own Cancel", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		await page.getByRole("button", { name: "Titan: Update all (1)" }).click();
		await page.getByRole("button", { name: "Maps: Install all (1)" }).click();
		await page.getByRole("button", { name: "Titan Maps: cancel" }).click();
		await expect(
			page.getByRole("button", { name: "Titan Maps: install" })
		).toBeVisible();
		await expect(
			page.getByRole("progressbar", { name: /Titan Core/u })
		).toBeVisible();
	});

	test("a failed pack that is uninstalled doesn't say Failed any more", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update", "pack-fails"]);
		const pack = page.locator(".ln-pack").filter({
			has: page.getByRole("button", { name: "Titan Core: details" }),
		});
		await pack.getByRole("button", { name: "Titan Core: update" }).click();
		const failed = pack.locator("[data-kind='failed']");
		await expect(failed).toBeVisible();
		await pack.click({ button: "right", position: { x: 120, y: 12 } });
		await page.getByRole("menuitem", { name: "Uninstall" }).click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Uninstall" })
			.click();
		await expect(
			pack.getByRole("button", { name: "Titan Core: install" })
		).toBeVisible();
		await expect(failed).toHaveCount(0);
	});

	test("Verify that ended while the window was gone says so, with Repair", async ({
		page,
	}) => {
		await open(page, "home", ["no-auto-update", "missed-damage"]);
		await expect(
			page.getByText(/^Titan Core: 1 file missing\./u)
		).toBeVisible();
		await page
			.locator("[data-sonner-toast]")
			.getByRole("button", { exact: true, name: "Repair" })
			.click();
		await expect(page.getByText("Titan Core is installed.")).toBeVisible({
			timeout: 20_000,
		});
	});

	test("packs are grouped in sections, each with its own bulk action", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		const titan = page.getByRole("region", { exact: true, name: "Titan" });
		const maps = page.getByRole("region", { exact: true, name: "Maps" });
		const modes = page.getByRole("region", { name: "Game modes" });
		await expect(titan.getByText("Titan Core")).toBeVisible();
		await expect(maps.getByText("Titan Maps")).toBeVisible();
		await expect(modes.getByText("All installed")).toBeVisible();
		await maps.getByRole("button", { name: "Maps: Install all (1)" }).click();
		await expect(
			page.getByRole("progressbar", { name: /Titan Maps/u })
		).toBeVisible();
		// Titan Core was not part of the Maps bulk install.
		await expect(
			page.getByRole("progressbar", { name: /Titan Core/u })
		).toHaveCount(0);
	});

	test("TF2 not found: install actions are disabled", async ({ page }) => {
		await open(page, "content", ["no-tf2", "no-auto-update"]);
		await expect(page.getByRole("alert")).toContainText("TF2 not found");
		// The way out is right in the notice (#1525).
		await expect(
			page.getByRole("button", { name: "Choose TF2 folder" })
		).toBeEnabled();
		for (const name of [
			"Maps: Install all (1)",
			"Titan Core: update",
			"Titan Maps: install",
		]) {
			await expect(page.getByRole("button", { name })).toBeDisabled();
		}
		await page.getByRole("button", { name: "Titan Core: details" }).click();
		for (const name of ["Verify files", "Repair", "Update"]) {
			await expect(page.getByRole("button", { name })).toBeDisabled();
		}
	});

	test("no packs: an empty state, not a blank list", async ({ page }) => {
		await open(page, "content", ["no-packs", "no-auto-update"]);
		await expect(page.getByText(/^No content packs yet\./u)).toBeVisible({
			timeout: 15_000,
		});
		await expect(page.getByRole("alert")).toHaveCount(0);
	});

	test("grid is the default; list and compact are kept after a reload", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		const card = page.locator(".ln-pack").first();
		await expect(card).toHaveAttribute("data-view", "grid");
		for (const view of ["List", "Compact"]) {
			const button = page.getByRole("button", { name: `${view} view` });
			await button.click();
			await expect(button).toHaveAttribute("aria-pressed", "true");
			await expect(card).toHaveAttribute("data-view", view.toLowerCase());
			expect(await seriousViolations(page)).toEqual([]);
			await page.reload();
			await expect(card).toHaveAttribute("data-view", view.toLowerCase());
		}
	});

	// #707: the team-colour gradient of the Compact tile is on every view.
	for (const theme of ["light", "dark"] as const) {
		test(`${theme}: grid, list and compact all carry the team gradient`, async ({
			page,
		}) => {
			await page.addInitScript((value) => {
				localStorage.setItem("theme", value);
			}, theme);
			await open(page, "content", ["no-auto-update"]);
			const item = page.locator(".dl-item").first();
			const backgrounds: string[] = [];
			for (const view of ["Grid", "List", "Compact"]) {
				await page.getByRole("button", { name: `${view} view` }).click();
				await expect(page.locator(".ln-pack").first()).toHaveAttribute(
					"data-view",
					view.toLowerCase()
				);
				const background = await item.evaluate(
					(el) => getComputedStyle(el).backgroundImage
				);
				expect(background).toContain("linear-gradient");
				backgrounds.push(background);
				const shots = process.env.SHOTS_DIR;
				if (shots) {
					await page.screenshot({
						path: `${shots}/707-${theme}-${view.toLowerCase()}.png`,
					});
				}
			}
			expect(new Set(backgrounds).size).toBe(1);
		});
	}

	test("search keeps the packs and extras that match", async ({ page }) => {
		await open(page, "content", ["no-auto-update"]);
		const search = page.getByRole("searchbox", { name: "Search packs" });
		await search.fill("hud");
		await expect(
			page.getByText("Enhanced MvM Upgrade HUD", { exact: true })
		).toBeVisible();
		await expect(page.getByText("Titan Core")).toHaveCount(0);
		await search.fill("zzz");
		await expect(page.getByText('Nothing here is called "zzz".')).toBeVisible();
	});

	test("search doesn't say a pack is missing without a list", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update", "no-packs"]);
		await expect(page.locator(".dl-empty")).toHaveCount(1);
		const search = page.getByRole("searchbox", { name: "Search packs" });
		await search.fill("zzz");
		await expect(search).toHaveValue("zzz");
		await expect(page.locator(".dl-empty")).toHaveCount(1);
		await expect(page.getByText(/Nothing here is called/u)).toHaveCount(0);
	});

	test("a pack's page shows its pictures, figures and actions, and Back returns to the same place", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		const list = page.locator("[data-slot='page-body']");
		const search = page.getByRole("searchbox", { name: "Search packs" });
		await search.fill("titan");
		await list.evaluate((el) => el.scrollTo(0, 120));
		await page.getByRole("button", { name: "Titan Core: update" }).hover();
		const scrolled = await list.evaluate((el) => el.scrollTop);
		expect(scrolled).toBeGreaterThan(0);
		await page.getByRole("button", { name: "Titan Core: details" }).click();
		const title = page.getByRole("heading", { level: 1 });
		await expect(title).toHaveText("Titan Core");
		await expect(
			page.getByRole("img", { name: "Titan Core, 1 of 4" })
		).toBeVisible();
		await expect(page.getByText("827", { exact: true })).toBeVisible();
		await expect(
			page.getByRole("button", { exact: true, name: "Update" })
		).toBeEnabled();
		expect(await seriousViolations(page)).toEqual([]);
		await page
			.getByRole("main")
			.getByRole("button", { exact: true, name: "Downloads" })
			.click();
		await expect(title).toHaveText("Downloads");
		await expect(search).toHaveValue("titan");
		expect(await list.evaluate((el) => el.scrollTop)).toBe(scrolled);
	});

	test("a HUD installs inside the launcher, once the other HUD may go off", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		await page.evaluate(() => {
			const opened: string[] = [];
			Object.assign(window, { opened });
			window.open = (url) => {
				opened.push(String(url));
				return null;
			};
		});
		const mods = page.getByRole("region", { name: "HUDs and mods" });
		const install = mods.getByRole("button", { name: "mysthud: install" });
		await install.click();
		const question = page.getByRole("alertdialog");
		await expect(question).toContainText("toonhud is in use now");
		expect(await seriousViolations(page)).toEqual([]);
		await question.getByRole("button", { name: "Cancel" }).click();
		await expect(question).toHaveCount(0);
		await install.click();
		await question.getByRole("button", { name: "Install and use" }).click();
		await expect(
			page.getByRole("progressbar", { name: /mysthud/u })
		).toBeVisible();
		await expect(
			page.getByText("mysthud is installed. Turned off: toonhud.")
		).toBeVisible({ timeout: 20_000 });
		await expect(
			mods.getByRole("button", { name: "mysthud: more" })
		).toBeVisible();
		expect(
			await page.evaluate(
				() => (window as unknown as { opened: string[] }).opened
			)
		).toEqual([]);
	});

	test("one upgrade station at a time, and the one turned off can come back", async ({
		page,
	}) => {
		await open(page, "downloads/mvm-upgrades", ["no-auto-update"]);
		const button = (name: string) =>
			page.getByRole("button", { exact: true, name });
		await button("Install").click();
		await expect(button("Uninstall")).toBeVisible({ timeout: 20_000 });
		const goTo = (id: string) =>
			page.evaluate((hash) => {
				window.location.hash = hash;
			}, id);
		await goTo("downloads/mvm-upgrades-premium");
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Premium Upgrades HUD"
		);
		await button("Install").click();
		const question = page.getByRole("alertdialog");
		await expect(question).toContainText(
			"Enhanced MvM Upgrade HUD is in use now"
		);
		await question.getByRole("button", { name: "Install and use" }).click();
		await expect(button("Uninstall")).toBeVisible({ timeout: 20_000 });

		await goTo("downloads/mvm-upgrades");
		await button("Turn on").click();
		await expect(question).toContainText("Premium Upgrades HUD is in use now");
		await question.getByRole("button", { name: "Turn on and use" }).click();
		await expect(
			page.getByText(
				"Enhanced MvM Upgrade HUD is on. Turned off: Premium Upgrades HUD."
			)
		).toBeVisible();
		await expect(button("Turn on")).toHaveCount(0);
	});

	test("a HUD with an update gets it on its own", async ({ page }) => {
		await open(page, "downloads/mysthud", ["old-mysthud"]);
		await expect(
			page.getByRole("progressbar", { name: /mysthud/u })
		).toBeVisible({ timeout: 20_000 });
		await expect(
			page.getByRole("button", { exact: true, name: "Uninstall" })
		).toBeVisible({ timeout: 20_000 });
		await expect(
			page.getByRole("button", { exact: true, name: "Update" })
		).toHaveCount(0);
	});

	test("download progress shows on every page, the speeds on Downloads", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		const speeds = page.getByRole("region", { name: "Network speed" });
		await expect(speeds).toContainText("Nothing is downloading");
		await expect(speeds).toContainText("Not tested yet");
		await page.getByRole("button", { name: "Maps: Install all (1)" }).click();
		await expect(speeds).toContainText("Singapore");
		await page.getByRole("button", { exact: true, name: "Settings" }).click();
		await expect(speeds).toBeHidden();
		const card = page.getByRole("button", { name: /^Downloading/u });
		await expect(card).toContainText("a second");
		await card.click();
		await expect(speeds).toBeVisible();
		// Nothing was sent until the click.
		await expect(speeds).toContainText("Not tested yet");
		await speeds.getByRole("button", { name: "Test upload" }).click();
		await expect(speeds).toContainText("3.4 MB a second");
		expect(await seriousViolations(page)).toEqual([]);
	});

	for (const theme of ["light", "dark"] as const) {
		test(`${theme}: the progress card also fits the narrow window`, async ({
			page,
		}) => {
			await page.setViewportSize({ height: 860, width: 1180 });
			await page.addInitScript(
				(value) => localStorage.setItem("theme", value),
				theme
			);
			await open(page, "content", ["no-auto-update"]);
			const speeds = page.getByRole("region", { name: "Network speed" });
			await page.getByRole("button", { name: "Maps: Install all (1)" }).click();
			await expect(speeds).toContainText("Singapore");
			await speeds.scrollIntoViewIfNeeded();
			await shot(page, `${theme}-downloads`);
			await page.getByRole("button", { exact: true, name: "Settings" }).click();
			const card = page.getByRole("button", { name: /^Downloading/u });
			await expect(card).toContainText("a second");
			await shot(page, `${theme}-card`);
			await page.setViewportSize({ height: 860, width: 520 });
			await expect(card).toBeVisible();
			await shot(page, `${theme}-narrow`);
			await expect(card).toBeHidden({ timeout: 15_000 });
		});
	}

	test("no speed is measured while TF2 runs", async ({ page }) => {
		await open(page, "content", ["no-auto-update", "playing"]);
		const speeds = page.getByRole("region", { name: "Network speed" });
		await expect(speeds).toContainText("Speeds aren't measured");
		await expect(
			speeds.getByRole("button", { name: "Test upload" })
		).toBeDisabled();
	});

	test("every download's page lists its files as a tree", async ({ page }) => {
		await open(page, "downloads/mvm-upgrades", ["no-auto-update"]);
		const files = page.getByRole("region", { name: "Files" });
		await expect(files).toContainText(
			"17 files that go in tf/custom/titan-mvm-upgrades"
		);
		await expect(files.getByText("hudupgradepanel.res")).toBeVisible();
		const folder = files.getByRole("button", { name: /^scripts\/ma_pu/u });
		await expect(folder).toHaveAttribute("aria-expanded", "false");
		await folder.click();
		await expect(files.getByText("mvm_pu_spy.txt")).toBeVisible();
		expect(await seriousViolations(page)).toEqual([]);
		const search = files.getByRole("searchbox", { name: "Search files" });
		await search.fill("medic");
		await expect(files.getByText("mvm_pu_medic.txt")).toBeVisible();
		await expect(files.getByText("hudupgradepanel.res")).toHaveCount(0);
		await search.fill("zzz");
		await expect(files.getByText('No file matches "zzz".')).toBeVisible();

		// A Titan pack has the same section.
		await open(page, "downloads/core", ["no-auto-update"]);
		await expect(files).toContainText("827 files in tf/custom/titan-core");
	});
});
