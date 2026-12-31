// Desktop UI against the browser mock (`?mock=` scenarios in src/lib/mock.ts)
// at the minimum window size (900×600). Guards the round-3 fixes: console
// errors, axe, busy installs, settings inputs, error states, layout.
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const PAGES = [
	"home",
	"feed",
	"downloads",
	"huds",
	"custom",
	"chat",
	"account",
	"settings",
] as const;

test.describe("every page", () => {
	for (const id of PAGES) {
		test(`${id}: no console errors, 404s or serious axe violations`, async ({
			page,
		}) => {
			const problems = watch(page);
			await open(page, id, ["no-auto-update", "signed-in"]);
			// Let queries settle.
			await page.waitForLoadState("networkidle");
			expect(await seriousViolations(page)).toEqual([]);
			expect(problems).toEqual([]);
		});
	}

	test("the theme in Settings switches and persists without errors", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "settings", ["no-auto-update"]);
		const html = page.locator("html");
		await expect(html).toHaveClass(/dark/u);
		await page
			.getByRole("group", { name: "Theme" })
			.getByRole("button", { name: "Light" })
			.click();
		await expect(html).toHaveClass(/light/u);
		// A reload while Vite still serves the lazy mock modules aborts them.
		await page.waitForLoadState("networkidle");
		await page.reload();
		await expect(html).toHaveClass(/light/u);
		expect(problems).toEqual([]);
	});
});

test.describe("installations", () => {
	test("unavailable folder: alert only, actions disabled", async ({ page }) => {
		await open(page, "custom", ["no-tf2", "no-auto-update"]);
		await expect(page.getByRole("alert")).toContainText(
			"Installations unavailable"
		);
		await expect(page.getByText("Nothing here.")).toHaveCount(0);
		await expect(page.getByRole("table")).toHaveCount(0);
		await expect(page.getByText("Total size")).toHaveCount(0);
		await expect(page.getByLabel("Filter entries")).toHaveCount(0);
		for (const name of ["Open folder", "Back up", "Restore"]) {
			await expect(page.getByRole("button", { name })).toBeDisabled();
		}
		// Retry can't find a folder that moved: the way out is to choose it.
		await expect(
			page.getByRole("alert").getByRole("button", { name: "Choose TF2 folder" })
		).toBeEnabled();
	});

	test("the backup progress bar is named", async ({ page }) => {
		await open(page, "custom", ["no-auto-update"]);
		await page.getByRole("button", { name: "Back up" }).click();
		await expect(
			page.getByRole("progressbar", { name: "Backup progress" })
		).toBeVisible();
	});

	test("restoring a backup closes the question", async ({ page }) => {
		await open(page, "custom", ["no-auto-update"]);
		await page.getByRole("button", { name: "Restore" }).click();
		await page.getByRole("button", { name: "Choose backup…" }).click();
		await expect(page.getByRole("alertdialog")).toHaveCount(0);
		await expect(page.getByText(/^Restored 500 files/u)).toBeVisible();
	});

	test("conflicts: a branched tree that folds and fits the window", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "custom", ["no-auto-update"]);
		const tree = page.getByRole("navigation", { name: "Conflicting files" });
		const head = tree.getByRole("button", {
			name: /scripts\/mod_textures\.txt/u,
		});
		await expect(head).toHaveAttribute("aria-expanded", "true");
		// The first entry is the copy TF2 loads, the rest are overridden.
		const rows = tree.locator('[data-open] [class~="branched-menu__item"]');
		await expect(rows.first()).toContainText("australium-rocket");
		await expect(rows.first()).toContainText("Loaded");
		await expect(tree.getByText("Overridden")).toHaveCount(5);
		// Nothing spills out of the card, whatever the path or entry names.
		const card = await tree.evaluate((nav) => {
			const box = nav.getBoundingClientRect();
			return [...nav.querySelectorAll("button")].every((el) => {
				const r = el.getBoundingClientRect();
				return r.left >= box.left - 1 && r.right <= box.right + 1;
			});
		});
		expect(card).toBe(true);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth
			)
		).toBe(true);
		await head.click();
		await expect(head).toHaveAttribute("aria-expanded", "false");
		await rows.first().click();
		expect(problems).toEqual([]);
	});
});

test.describe("account", () => {
	test("offline with a session: no sign-in prompt", async ({ page }) => {
		await open(page, "account", ["account-offline", "no-auto-update"]);
		await expect(page.getByRole("alert")).toContainText("Can't reach Titan", {
			timeout: 15_000,
		});
		await expect(page.getByRole("button", { name: /Sign in/u })).toHaveCount(0);
		await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
	});

	test("signed in: the bell lists unread notifications", async ({ page }) => {
		await open(page, "account", ["signed-in", "no-auto-update"]);
		await page.getByRole("button", { name: "Notifications, 3 unread" }).click();
		await expect(page.getByText("Giveaway won")).toBeVisible({
			timeout: 15_000,
		});
		expect(await seriousViolations(page)).toEqual([]);
		// Unread or All: once read, a notification is under All only.
		await page.getByRole("button", { name: /Giveaway won/u }).click();
		await page.getByRole("button", { name: "Notifications, 2 unread" }).click();
		await expect(page.getByText("Giveaway won")).toHaveCount(0);
		await page.getByRole("button", { exact: true, name: "All" }).click();
		await expect(page.getByText("Giveaway won")).toBeVisible();
	});

	test("balances are short from 10,000 up, exact on hover", async ({
		page,
	}) => {
		await open(page, "account", [
			"signed-in",
			"big-balances",
			"no-auto-update",
		]);
		const credits = page.getByText("$1.2M", { exact: true });
		await expect(credits).toBeVisible({ timeout: 15_000 });
		await expect(page.getByText("48.2K", { exact: true })).toBeVisible();
		await expect(page.getByText("12.9K", { exact: true })).toBeVisible();
		await credits.hover();
		await expect(
			page.getByText("Credits: $1,234,567.89", { exact: true })
		).toBeVisible();
		expect(await seriousViolations(page)).toEqual([]);
	});

	test("notifications that fail to load show an error, not an empty list", async ({
		page,
	}) => {
		await open(page, "account", [
			"signed-in",
			"notifications-error",
			"no-auto-update",
		]);
		await page.getByRole("button", { name: /^Notifications/u }).click();
		await expect(page.getByRole("alert")).toContainText(
			"Couldn't load notifications",
			{ timeout: 15_000 }
		);
		await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
	});

	test("signed out: sign-in prompt", async ({ page }) => {
		await open(page, "account", ["no-auto-update"]);
		await expect(
			page.getByRole("button", { name: "Sign in with titan" })
		).toBeVisible();
	});

	test("sign-in waits for the browser and can be cancelled", async ({
		page,
	}) => {
		await open(page, "account", ["no-auto-update", "sign-in-waits"]);
		await page.getByRole("button", { name: "Sign in with titan" }).click();
		await expect(
			page.getByRole("heading", { name: "Finish in your browser" })
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Open browser again" })
		).toBeEnabled();
		await page.getByRole("button", { name: "Cancel" }).click();
		await expect(
			page.getByRole("button", { name: "Sign in with titan" })
		).toBeVisible();
	});

	test("opening the browser again gives a sign-in its time again", async ({
		page,
	}) => {
		await page.clock.install();
		await open(page, "account", ["no-auto-update", "sign-in-waits"]);
		const signIn = page.getByRole("button", { name: "Sign in with titan" });
		const waits = page.getByRole("heading", { name: "Finish in your browser" });
		await signIn.click();
		await expect(waits).toBeVisible();
		await page.clock.fastForward("09:00");
		await page.getByRole("button", { name: "Open browser again" }).click();
		await page.clock.fastForward("02:00");
		await expect(waits).toBeVisible();
		await page.clock.fastForward("09:00");
		await expect(page.getByText("Sign-in timed out. Try again.")).toBeVisible();
		await expect(signIn).toBeVisible();
	});

	test("a sign-in link that comes too late says so", async ({ page }) => {
		await open(page, "account", ["no-auto-update", "sign-in-late"]);
		await expect(page.getByText("Sign-in timed out. Try again.")).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Sign in with titan" })
		).toBeVisible();
	});

	test("signing in toasts the account name", async ({ page }) => {
		await open(page, "account", ["no-auto-update"]);
		await page.getByRole("button", { name: "Sign in with titan" }).click();
		await expect(page.getByText(/^Signed in as /u)).toBeVisible({
			timeout: 10_000,
		});
	});
});

test.describe("settings", () => {
	test("switches are named by their labels", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		const autoUpdate = page.getByRole("switch", {
			name: "Auto-update content",
		});
		await expect(autoUpdate).not.toBeChecked();
		await expect(
			page.getByRole("switch", { name: "Close to tray" })
		).toBeVisible();
		// Clicking the label toggles its switch.
		await page.getByText("Auto-update content", { exact: true }).click();
		await expect(autoUpdate).toBeChecked();
	});

	test("a Mac with two TF2s: says where each is and switches", async ({
		page,
	}) => {
		await open(page, "settings", ["no-auto-update", "mac-bottles"]);
		await expect(
			page.getByText("Found in CrossOver bottle “Steam”")
		).toBeVisible();
		await page.getByRole("combobox", { name: "Which TF2" }).click();
		await page.getByRole("option", { name: "Whisky bottle “Games”" }).click();
		await expect(
			page.getByText("Found in Whisky bottle “Games”")
		).toBeVisible();
		expect(await seriousViolations(page)).toEqual([]);
		await page.getByRole("button", { name: "Use auto-detection" }).click();
		await expect(
			page.getByText("Found in CrossOver bottle “Steam”")
		).toBeVisible();
	});

	test("one TF2 leaves nothing to switch", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await expect(page.getByText("Detected", { exact: true })).toBeVisible();
		await expect(page.getByRole("combobox", { name: "Which TF2" })).toHaveCount(
			0
		);
	});

	test("a launcher update on its way shows how far it is", async ({ page }) => {
		await open(page, "settings", ["no-auto-update", "update-downloading"]);
		await expect(
			page.getByRole("progressbar", { name: "Update download" })
		).toHaveAttribute("aria-valuenow", "42");
		await expect(
			page.getByRole("button", { name: "Check for updates" })
		).toHaveCount(0);
	});

	test("download concurrency is a slider, saved once when let go", async ({
		page,
	}) => {
		await open(page, "settings", ["no-auto-update"]);
		const slider = page.getByRole("slider", { name: "Download concurrency" });
		await expect(slider).toHaveValue("4");
		const track = page.locator(
			"#setting-concurrency [data-slot='slider-track']"
		);
		// The rows above decide how far down it is, and the mouse needs it on screen.
		await track.evaluate((element) =>
			element.scrollIntoView({ behavior: "instant", block: "center" })
		);
		const box = await track.boundingBox();
		expect(box).toBeTruthy();
		if (!box) {
			return;
		}
		// Grab the thumb (4 of 1–16) and drag it to the end: many steps, one save.
		const y = box.y + box.height / 2;
		await page.mouse.move(box.x + (box.width * 3) / 15, y);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width + 20, y, { steps: 12 });
		await expect(slider).toHaveValue("16");
		await expect(
			page.locator("#setting-concurrency").getByText("16", { exact: true })
		).toBeVisible();
		await expect(page.getByText("Settings saved")).toHaveCount(0);
		await page.mouse.up();
		await expect(page.getByText("Settings saved")).toHaveCount(1);
		// Saved in the backend: still 16 after leaving the page.
		await page.getByRole("button", { name: "Downloads", exact: true }).click();
		await page.getByRole("button", { exact: true, name: "Settings" }).click();
		await expect(slider).toHaveValue("16");

		// The keys move it too, within 1–16.
		await slider.focus();
		await slider.press("Home");
		await expect(slider).toHaveValue("1");
		await slider.press("ArrowLeft");
		await expect(slider).toHaveValue("1");
		await slider.press("ArrowRight");
		await expect(slider).toHaveValue("2");
		expect(await seriousViolations(page)).toEqual([]);
	});

	test("open-source licenses show the bundled notices (UI + Rust crates)", async ({
		page,
	}) => {
		// The dev server has no notices (vite build emits them): serve stand-ins.
		await page.route("**/THIRD_PARTY_NOTICES.txt", (route) =>
			route.fulfill({
				body: "react 19.3.1\nLicense: MIT",
				contentType: "text/plain",
			})
		);
		await page.route("**/THIRD_PARTY_NOTICES-rust.txt", (route) =>
			route.fulfill({
				body: "tauri 2.0.0\nLicense: Apache-2.0 OR MIT",
				contentType: "text/plain",
			})
		);
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "View licenses" }).click();
		const dialog = page.getByRole("dialog", { name: "Open-source licenses" });
		await expect(dialog).toContainText("react 19.3.1");
		await expect(dialog).toContainText("tauri 2.0.0");
		expect(await seriousViolations(page)).toEqual([]);
	});

	test("the app can be quit from the window", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await expect(page.getByRole("button", { name: "Quit" })).toBeVisible();
	});
});

test.describe("launcher updates", () => {
	test("a downloaded update shows a small restart prompt", async ({ page }) => {
		const problems = watch(page);
		await open(page, "content", ["no-auto-update", "update-ready"]);
		const prompt = page.getByRole("region", { name: "Update ready" });
		await expect(prompt).toContainText("Titan Launcher 0.1.1 is downloaded");
		expect(await seriousViolations(page)).toEqual([]);
		await prompt.getByRole("button", { name: "Restart to update" }).click();
		await expect(prompt).toBeHidden();
		expect(problems).toEqual([]);
	});

	test("Later hides the prompt and Settings keeps the restart", async ({
		page,
	}) => {
		await open(page, "settings", ["no-auto-update", "update-ready"]);
		const prompt = page.getByRole("region", { name: "Update ready" });
		await prompt.getByRole("button", { name: "Later" }).click();
		await expect(prompt).toBeHidden();
		await expect(
			page.getByRole("button", { name: "Restart to update" })
		).toBeVisible();
	});
});
