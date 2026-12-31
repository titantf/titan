// Parties and "Who wants to play" (#2202) in the launcher, with the website's
// own components against the browser mock (src/site/mock-party.ts): the bar and
// its window, the list on Home, a quiet server's row, a server that is ready,
// signed out, offline and a narrow window. LIVE_SHOTS saves screenshots for
// the issue.
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const shots = process.env.LIVE_SHOTS;
const QUIET = "Titan SEA #5";
const JOINED = "203.0.113.7:27015";

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${shots}/2202-launcher-${name}.png` });
	}
};

const bar = (page: Page) => page.getByRole("region", { name: "Your party" });
const opener = (page: Page) =>
	bar(page).getByRole("button", { name: /^Open your party/u });
const tabs = (page: Page) => page.getByRole("tablist", { name: "Your party" });
const wants = (page: Page) =>
	page.getByRole("region", { name: "Who wants to play" });
const servers = (page: Page) =>
	page.getByRole("region", { name: "Live servers" });

const openHome = (page: Page, mocks: string[] = []) =>
	open(page, "home", ["no-auto-update", ...mocks]);
const goTo = (page: Page, hash: string) =>
	page.evaluate((to) => {
		window.location.hash = to;
	}, hash);

for (const theme of ["light", "dark"] as const) {
	test.describe(theme, () => {
		test.beforeEach(({ page }) =>
			page.addInitScript((value) => localStorage.setItem("theme", value), theme)
		);

		test("the party bar, its window and the chat", async ({ page }) => {
			const problems = watch(page);
			await openHome(page, ["signed-in", "party", "wants"]);
			await expect(bar(page)).toContainText("Cave-in");
			await expect(opener(page)).toHaveAccessibleName(
				"Open your party, 2 new messages"
			);
			await shot(page, `bar-${theme}`);

			await opener(page).click();
			await expect(
				page.getByRole("list", { name: "Party members" })
			).toContainText("Medic Main");
			await shot(page, `window-${theme}`);
			expect(await seriousViolations(page, "[role='dialog']")).toEqual([]);
			// A member's menu opens with a press, one at a time.
			const lead = page.getByRole("menuitem", { name: "Make leader" });
			await expect(lead).toHaveCount(0);
			await page.getByRole("button", { name: "More for Medic Main" }).click();
			await expect(lead).toHaveCount(1);
			await page.keyboard.press("Escape");
			await expect(lead).toHaveCount(0);

			await tabs(page).getByRole("tab", { name: "Chat" }).click();
			const chat = page.getByRole("log");
			await expect(chat).toContainText("I can play medic");
			await page
				.getByRole("textbox", { name: "Message to your party" })
				.fill("Ready when you are");
			await page.keyboard.press("Enter");
			await expect(chat).toContainText("Ready when you are");
			// Read, here and on every device of the player.
			await expect(opener(page)).toHaveAccessibleName("Open your party");
			await shot(page, `chat-${theme}`);
			expect(await seriousViolations(page, "[role='dialog']")).toEqual([]);

			await tabs(page).getByRole("tab", { name: "Invite" }).click();
			await expect(page.getByText("SAMPLE22")).toBeVisible();
			await shot(page, `invite-${theme}`);
			expect(problems).toEqual([]);
		});

		test("Me too and off the list again", async ({ page }) => {
			const problems = watch(page);
			await openHome(page, ["signed-in", "wants"]);
			const list = wants(page);
			const button = (words: string) =>
				list.getByRole("button", { exact: true, name: `${words}: Cave-in` });
			await expect(button("Me too")).toBeVisible();
			await list.scrollIntoViewIfNeeded();
			await shot(page, `wants-${theme}`);
			await button("Me too").click();
			await expect(button("You're in")).toHaveAttribute("aria-pressed", "true");
			// Back from its pressed look, or axe reads the colours half way.
			await expect(button("You're in")).toHaveCSS("opacity", "1");
			await shot(page, `wants-pressed-${theme}`);
			expect(
				await seriousViolations(page, "section[aria-label='Who wants to play']")
			).toEqual([]);
			await button("You're in").click();
			await expect(button("Me too")).toBeVisible();
			expect(problems).toEqual([]);
		});
	});
}

test("every page of the launcher has the bar, a titan.tf page its own", async ({
	page,
}) => {
	await open(page, "downloads", ["no-auto-update", "signed-in", "party"]);
	await expect(bar(page)).toHaveCount(1);
	await goTo(page, "site/servers");
	await expect(bar(page)).toHaveCount(0);
	await goTo(page, "home");
	await expect(bar(page)).toHaveCount(1);
});

test("Join now goes there with the launcher's own way to connect", async ({
	page,
}) => {
	await openHome(page, ["signed-in", "wants"]);
	await wants(page).getByRole("button", { name: "Join now: Upward" }).click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-mock-joined",
		JOINED
	);
});

test("start a party from an empty list", async ({ page }) => {
	await openHome(page, ["signed-in"]);
	await expect(wants(page)).toContainText("Nobody has picked anything yet.");
	await expect(bar(page)).toHaveCount(0);
	await wants(page).getByRole("button", { name: "Start a party" }).click();
	await expect(bar(page)).toContainText("Only you so far");
	await expect(tabs(page)).toBeVisible();
});

test("a server that is ready: Connect now joins it", async ({ page }) => {
	await openHome(page, ["signed-in", "server-ready"]);
	const ready = page.getByRole("region", { name: "Server queue" });
	await expect(ready).toContainText("Titan Sample #7 is ready");
	// One bar at a time.
	await expect(bar(page)).toHaveCount(0);
	await shot(page, "server-ready");
	await ready.getByRole("button", { name: "Connect now" }).click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-mock-joined",
		JOINED
	);
	await expect(
		ready.getByRole("button", { name: "Connect again" })
	).toBeVisible();
});

test("a quiet server's row has the same button", async ({ page }) => {
	await openHome(page, ["quiet-favourite", "signed-in"]);
	const row = servers(page);
	const button = (words: string) =>
		row.getByRole("button", { exact: true, name: `${words}: ${QUIET}` });
	// The quiet server alone has it, and Connect stays.
	await expect(row.getByRole("button", { name: /^Me too: /u })).toHaveCount(1);
	await expect(
		row.getByRole("button", { name: `Connect to ${QUIET}` })
	).toBeEnabled();
	await button("Me too").click();
	await expect(button("You're in")).toHaveAttribute("aria-pressed", "true");
	await shot(page, "quiet-row");
	await button("You're in").click();
	await expect(button("Me too")).toBeVisible();
});

test("a press that isn't saved says so and can be tried again", async ({
	page,
}) => {
	await openHome(page, ["quiet-favourite", "signed-in", "interested-fails"]);
	const button = servers(page).getByRole("button", {
		name: `Me too: ${QUIET}`,
	});
	await button.click();
	await expect(page.getByText("You are not on the list")).toBeVisible();
	await expect(button).toBeEnabled();
});

test("signed out: the list asks to sign in and there is no bar", async ({
	page,
}) => {
	await openHome(page, ["quiet-favourite", "sign-in-waits", "party"]);
	const signIn = wants(page).getByRole("button", { name: "Sign in to join" });
	await expect(signIn).toBeVisible();
	await expect(bar(page)).toHaveCount(0);
	await expect(
		servers(page).getByRole("button", { name: /^Me too: /u })
	).toHaveCount(0);
	await signIn.scrollIntoViewIfNeeded();
	await shot(page, "signed-out");
	await signIn.click();
	await expect(wants(page)).toContainText("Sign in on titan.tf.");
	await expect(
		wants(page).getByRole("button", { name: "Open the page again" })
	).toBeVisible();
});

test("signed out: the cards share one sign-in and its time", async ({
	page,
}) => {
	await page.clock.install();
	await openHome(page, ["quiet-favourite", "sign-in-waits", "party"]);
	const signIn = wants(page).getByRole("button", { name: "Sign in to join" });
	await signIn.click();
	await page.clock.fastForward("09:00");
	// The account card, while the first one was started on the list.
	await page.getByRole("button", { name: "Open browser again" }).click();
	await page.clock.fastForward("02:00");
	await expect(
		wants(page).getByRole("button", { name: "Open the page again" })
	).toBeVisible();
	await page.getByRole("button", { name: "Cancel" }).click();
	await expect(signIn).toBeVisible();
	await page.clock.fastForward("11:00");
	await expect(page.getByText("Sign-in timed out. Try again.")).toHaveCount(0);
});

test("offline: no bar, no buttons, and the list says why", async ({ page }) => {
	await openHome(page, ["quiet-favourite", "signed-in", "party", "offline"]);
	await expect(wants(page)).toContainText("once titan.tf answers");
	await expect(wants(page).getByRole("button")).toHaveCount(0);
	await expect(bar(page)).toHaveCount(0);
	await expect(
		servers(page).getByRole("button", { name: `Connect to ${QUIET}` })
	).toBeVisible();
});

test.describe("narrow window, 520 px", () => {
	test.use({ viewport: { height: 860, width: 520 } });

	test("the bar, its window and the rows fit", async ({ page }) => {
		await openHome(page, ["quiet-favourite", "signed-in", "party", "wants"]);
		await expect(bar(page)).toBeVisible();
		const whole = await bar(page).boundingBox();
		const row = servers(page).getByRole("button", { name: `Me too: ${QUIET}` });
		await expect(row).toHaveCount(1);
		const small = await row.boundingBox();
		const main = await servers(page)
			.getByRole("button", { name: `Connect to ${QUIET}` })
			.boundingBox();
		if (!(whole && small && main)) {
			throw new Error("the bar or a button is not visible");
		}
		expect(whole.x).toBeGreaterThanOrEqual(0);
		expect(whole.x + whole.width).toBeLessThanOrEqual(520);
		expect(small.x + small.width).toBeLessThanOrEqual(main.x);
		await wants(page).scrollIntoViewIfNeeded();
		await shot(page, "narrow");
		await opener(page).click();
		await expect(tabs(page)).toBeVisible();
		await shot(page, "narrow-window");
	});
});
