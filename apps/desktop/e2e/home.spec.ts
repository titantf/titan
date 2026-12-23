// The Home page (issues #570 and #654) against the browser mock: the first
// page on start, the header with Play and Quick connect, live servers,
// downloads with Update all, the account card signed in and out and the
// release notes.
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

test.describe("home", () => {
	test("opens first, at the top of the sidebar", async ({ page }) => {
		await page.goto("/?mock=no-auto-update");
		const nav = page.getByRole("navigation", { name: "Pages" });
		await expect(nav.getByRole("button").first()).toHaveText("Home");
		await expect(nav.getByRole("button", { name: "Home" })).toHaveAttribute(
			"aria-current",
			"page"
		);
		await expect(page.getByRole("region", { name: "Play" })).toBeVisible();
	});

	test("Community ends in the site's arrow, which opens its pages in place (#1545)", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "downloads", ["no-auto-update"]);
		const nav = page.getByRole("navigation", { name: "Pages" });
		const community = nav.getByRole("button", {
			exact: true,
			name: "Community",
		});
		const arrow = nav.getByRole("button", { name: "Community pages" });
		const stats = nav.getByRole("button", { exact: true, name: "Stats" });
		const title = page.getByRole("heading", { level: 1 });
		// Only the row with pages under it has one.
		await expect(nav.locator(".rail-chevron")).toHaveCount(1);
		await expect(arrow).toHaveAttribute("aria-expanded", "false");
		await expect(stats).toHaveCount(0);
		// At the end of the row, inside its pill and clear of the name.
		const pill = await community.boundingBox();
		const mark = await arrow.locator("svg").boundingBox();
		const name = await community.locator(".rail-label").boundingBox();
		if (!(pill && mark && name)) {
			throw new Error("no arrow on the row");
		}
		expect(mark.x).toBeGreaterThanOrEqual(name.x + name.width);
		expect(mark.x + mark.width).toBeLessThanOrEqual(pill.x + pill.width);

		await arrow.click();
		await expect(arrow).toHaveAttribute("aria-expanded", "true");
		await expect(stats).toBeVisible();
		await expect(title).toHaveText("Downloads");
		expect(await seriousViolations(page)).toEqual([]);
		await arrow.click();
		await expect(stats).toHaveCount(0);

		// The name still opens Community, with its pages under it.
		await community.click();
		await expect(community).toHaveAttribute("aria-current", "page");
		await expect(arrow).toHaveAttribute("aria-expanded", "true");
		await arrow.click();
		await expect(stats).toHaveCount(0);
		await expect(community).toHaveAttribute("aria-current", "page");
		expect(problems).toEqual([]);
	});

	test("the sidebar is titan.tf's nav, with the launcher's own pages (#1137)", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "home", ["no-auto-update"]);
		const nav = page.getByRole("navigation", { name: "Pages" });
		const home = nav.getByRole("button", { exact: true, name: "Home" });
		// The site's rail row: its pill lit and the words bold on the open page.
		await expect(home).toHaveClass(/\brail-row\b/u);
		await expect(home).toHaveAttribute("data-active", "true");
		await expect(home).toHaveCSS("font-weight", "700");
		for (const name of ["Downloads", "HUDs", "Installations"]) {
			const row = nav.getByRole("button", { exact: true, name });
			await expect(row).toHaveClass(/\brail-row\b/u);
			await expect(row).not.toHaveAttribute("data-active");
		}
		// Account and Settings live in the account menu, not the list (#1137).
		for (const name of ["Account", "Settings"]) {
			await expect(nav.getByRole("button", { exact: true, name })).toHaveCount(
				0
			);
		}
		const downloads = nav.getByRole("button", {
			exact: true,
			name: "Downloads",
		});
		await downloads.click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Downloads"
		);
		await expect(downloads).toHaveAttribute("aria-current", "page");
		await expect(downloads).toHaveAttribute("data-active", "true");
		await expect(home).not.toHaveAttribute("data-active");
		// In the middle of the column, as on the site, when it has room to be.
		const offset = await nav.evaluate((el) => {
			const list = el.firstElementChild;
			if (!list || el.scrollHeight > el.clientHeight) {
				return 0;
			}
			const box = el.getBoundingClientRect();
			const rows = list.getBoundingClientRect();
			return Math.abs(rows.top + rows.height / 2 - (box.top + box.height / 2));
		});
		expect(offset).toBeLessThanOrEqual(2);
		expect(problems).toEqual([]);
	});

	test("play: Play and Quick connect to the busiest server with a free seat", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "home", ["no-auto-update"]);
		const play = page.getByRole("region", { name: "Play" });
		await expect(
			play.getByText("Team Fortress 2 · found on this PC")
		).toBeVisible();
		await expect(
			play.getByRole("heading", { name: "Ready to play" })
		).toBeVisible();
		await expect(
			play.getByRole("button", { exact: true, name: "Play" })
		).toBeEnabled();
		await play
			.getByRole("button", {
				name: "Quick connect Titan SEA #4 — Chill Zone · 21 / 32",
			})
			.click();
		await expect(
			play.getByRole("button", { name: /We Are Titan$/u })
		).toBeVisible();

		const servers = page.getByRole("region", { name: "Live servers" });
		await expect(servers.getByText(/servers? live now/u)).toBeVisible();
		// The full MvM server is listed as full; Quick connect skips it.
		await expect(
			servers.getByRole("button", {
				name: "Full: connect to Titan SEA #1 — MvM",
			})
		).toBeVisible();
		// All servers is titan.tf's Play page in the window (#944).
		await servers.getByRole("button", { name: "All servers" }).click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Play");
		await expect(page.locator("[data-mock-site]")).toHaveText(
			"titan.tf/servers"
		);
		expect(problems).toEqual([]);
	});

	test("without TF2: Choose TF2 folder and Look again", async ({ page }) => {
		await open(page, "home", ["no-auto-update", "no-tf2"]);
		const play = page.getByRole("region", { name: "Play" });
		await expect(
			play.getByText("Team Fortress 2 · not found on this PC")
		).toBeVisible();
		await expect(
			play.getByRole("heading", { name: "Find your TF2" })
		).toBeVisible();
		await expect(
			play.getByRole("button", { name: "Choose TF2 folder" })
		).toBeVisible();
		await expect(
			play.getByRole("button", { name: "Look again" })
		).toBeVisible();
		await expect(
			play.getByRole("button", { name: /Quick connect/u })
		).toHaveCount(0);
	});

	test("a Mac without TF2: how to get it, in plain words", async ({ page }) => {
		const problems = watch(page);
		await open(page, "home", ["no-auto-update", "mac-no-tf2"]);
		await expect(
			page.getByText("Team Fortress 2 · not found on this Mac")
		).toBeVisible();
		const setup = page.getByRole("region", { name: "TF2 on a Mac" });
		await expect(
			setup.getByText(/^Valve stopped the Mac version of TF2 in 2024\./u)
		).toBeVisible();
		await expect(
			setup.getByRole("button", { name: "Get CrossOver" })
		).toBeEnabled();
		await expect(
			setup.getByRole("button", { name: "Get Sikarugir" })
		).toBeEnabled();
		await expect(
			page.getByRole("button", { name: "Choose TF2 folder" })
		).toBeVisible();
		expect(await seriousViolations(page)).toEqual([]);
		expect(problems).toEqual([]);
	});

	test("the Mac card stays away from a PC and from a Mac with TF2", async ({
		page,
	}) => {
		const setup = page.getByRole("region", { name: "TF2 on a Mac" });
		await open(page, "home", ["no-auto-update", "no-tf2"]);
		await expect(
			page.getByText("Team Fortress 2 · not found on this PC")
		).toBeVisible();
		await expect(setup).toHaveCount(0);
		await open(page, "home", ["no-auto-update", "mac-bottles"]);
		await expect(
			page.getByText("Team Fortress 2 · found in CrossOver bottle “Steam”")
		).toBeVisible();
		await expect(setup).toHaveCount(0);
	});

	test("Update all updates the packs with an update waiting", async ({
		page,
	}) => {
		await open(page, "home", ["no-auto-update"]);
		const downloads = page.getByRole("region", { name: "Downloads" });
		await expect(downloads.getByText("update waiting")).toBeVisible();
		await expect(downloads.getByText("Update ready")).toBeVisible();
		await expect(
			downloads.getByRole("img", { name: /^On disk: / })
		).toBeVisible();
		await downloads.getByRole("button", { name: "Update all" }).click();
		await expect(downloads.getByText(/up to date\.$/u)).toBeVisible({
			timeout: 15_000,
		});
		await expect(
			downloads.getByRole("button", { name: "Update all" })
		).toHaveCount(0);
		await expect(
			downloads.getByRole("button", { name: "All packs" })
		).toBeVisible();
	});

	test("a first install shows how far it is", async ({ page }) => {
		await open(page, "home", ["no-auto-update", "nothing-installed"]);
		const downloads = page.getByRole("region", { name: "Downloads" });
		const bar = downloads.getByRole("progressbar", { name: "All downloads" });
		await expect(bar).toHaveCount(0);
		await downloads.getByRole("button", { name: "Install" }).click();
		await expect(
			downloads.getByText(/ · Downloading · .+ of .+/u)
		).toBeVisible();
		const now = async () => Number(await bar.getAttribute("aria-valuenow"));
		const before = await now();
		await expect.poll(now).toBeGreaterThan(before);
		await expect(downloads.getByText("pack installed")).toBeVisible({
			timeout: 15_000,
		});
		await expect(bar).toHaveCount(0);
	});

	test("the account card: sign in, or level, credits and notifications", async ({
		page,
	}) => {
		await open(page, "home", ["no-auto-update"]);
		const card = page.getByRole("region", { name: "Account" });
		await expect(
			card.getByRole("button", { name: "Sign in with Titan" })
		).toBeVisible();

		await open(page, "home", ["no-auto-update", "signed-in"]);
		await expect(card.getByText("Heavy Weapons Guy")).toBeVisible();
		await expect(card.getByRole("progressbar")).toHaveAttribute(
			"aria-valuenow",
			"64"
		);
		await expect(card.getByText(/^credits?$/u)).toBeVisible();
		await expect(card.getByText(/^new notifications?$/u)).toBeVisible();
		await card.getByRole("button", { name: "Open" }).click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Account");
	});

	test("what's new shows the release notes", async ({ page }) => {
		await open(page, "home", ["no-auto-update"]);
		const news = page.getByRole("region", { name: "What's new" });
		await expect(news.getByText(/^Launcher \d+\.\d+\.\d+$/u)).toBeVisible();
		expect(await news.getByRole("listitem").count()).toBeGreaterThan(0);
	});

	test("signed in and out: no serious axe violations", async ({ page }) => {
		for (const mocks of [["no-auto-update"], ["no-auto-update", "signed-in"]]) {
			await open(page, "home", mocks);
			await page.waitForLoadState("networkidle");
			expect(await seriousViolations(page)).toEqual([]);
		}
	});
});
