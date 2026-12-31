// The admin application asks for a moderator's record (#1509): /apply as a
// player, as a moderator who is 30 days short on the team and as a moderator
// who meets every line, at desktop 1440 and phone 390. No application is sent.
// The two moderators get their record from the dev-only test-staff-record
// script. With E2E_PROOF_SHOTS=1 (e2e-one.yml) it also attaches shots, as
// close proof.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";

import {
	type Browser,
	expect,
	type Locator,
	type Page,
	type TestInfo,
	test,
} from "@playwright/test";

import {
	BASE_URL,
	ROLE_USERS,
	type SessionRole,
	storageStateFor,
	WEB_DIR,
} from "../env";
import { forceTheme, routeDemoCdn } from "../fixtures";

const SHOTS = process.env.E2E_PROOF_SHOTS === "1";

const SIZES = [
	{ height: 900, phone: false, width: 1440 },
	{ height: 844, phone: true, width: 390 },
] as const;
type Size = (typeof SIZES)[number];

/** Days on the team that the `modNew` moderator still misses. */
const DAYS_SHORT = 30;

interface Check {
	have: number;
	key: string;
	label: string;
	met: boolean;
	need: number;
}

/** Gives the demo moderator behind `role` a record, `short` days too new. */
function giveRecord(role: SessionRole, short: number) {
	execFileSync(
		"bun",
		[
			"src/scripts/test-staff-record.ts",
			"--user",
			ROLE_USERS[role],
			"--days-short",
			String(short),
		],
		{
			cwd: join(WEB_DIR, "..", "server"),
			encoding: "utf8",
			env: { ...process.env, HYPE_TEST_SESSIONS: "true" },
		}
	);
}

async function openAs(browser: Browser, role: SessionRole, size: Size) {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		hasTouch: size.phone,
		isMobile: size.phone,
		storageState: storageStateFor(role),
		viewport: { height: size.height, width: size.width },
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	await forceTheme(page, "dark");
	return { context, page };
}

/** The server's admin checklist for the signed-in account. */
async function adminChecks(page: Page): Promise<Check[]> {
	const res = await page.request.get(
		"/api/support/applications/admin/eligibility"
	);
	expect(res.status()).toBe(200);
	return ((await res.json()) as { checks: Check[] }).checks;
}

/** The Admin card of the overview. */
const adminCard = (page: Page) =>
	page.locator("section").filter({
		has: page.getByRole("heading", { exact: true, level: 2, name: "Admin" }),
	});

const title = (page: Page, name: string) =>
	page.getByRole("heading", { exact: true, level: 1, name });

const submitButton = (page: Page) =>
	page.getByRole("button", { exact: true, name: "Submit application" });

/** Ticks every pledge of the open form; retried until the page is live. */
async function tickAll(page: Page) {
	const boxes = page
		.locator("form")
		.filter({ has: submitButton(page) })
		.getByRole("checkbox");
	await expect(boxes.first()).toBeVisible();
	for (const box of await boxes.all()) {
		await expect(async () => {
			await box.check({ timeout: 2000 });
		}).toPass({ timeout: 20_000 });
	}
}

/** No sideways scroll, and on a hand-started run a picture of what shows. */
async function look(page: Page, info: TestInfo, size: Size, what: string) {
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth)
	).toBeLessThanOrEqual(size.width);
	if (!SHOTS) {
		return;
	}
	await page
		.waitForLoadState("networkidle", { timeout: 5000 })
		.catch(() => undefined);
	const body = await page.screenshot();
	const name = `1509-${what}-${size.width}.png`;
	await info.attach(name, { body, contentType: "image/png" });
	const sha1 = createHash("sha1").update(body).digest("hex");
	process.stdout.write(`1509-shot ${name} ${sha1}\n`);
}

/** Puts `target` in the middle of the screen, clear of the fixed bars. */
const center = (target: Locator) =>
	target.evaluate((el) =>
		el.scrollIntoView({ behavior: "instant", block: "center" })
	);

// One worker, in order: the moderators get their record once.
test.describe.configure({ mode: "default" });

test.beforeAll(() => {
	giveRecord("mod", 0);
	giveRecord("modNew", DAYS_SHORT);
});

for (const size of SIZES) {
	test(`apply as a player: admin comes after moderator (#1509, ${size.width})`, async ({
		browser,
	}, info) => {
		const { context, page } = await openAs(browser, "user", size);

		// The admin address opens the overview, not the form.
		await page.goto("/apply/admin");
		await expect(title(page, "Join the staff team")).toBeVisible();
		await expect(title(page, "Admin application")).toHaveCount(0);
		await expect(submitButton(page)).toHaveCount(0);

		const card = adminCard(page);
		await expect(card).toHaveCount(1);
		await expect(card).toContainText(
			"Admin comes after Moderator. Become a moderator first, and this application opens for you."
		);
		await expect(card.getByRole("link")).toHaveCount(1);
		const link = card.getByRole("link", {
			exact: true,
			name: "Apply for moderator",
		});
		await expect(link).toHaveAttribute("href", "/apply/moderator");
		await center(card);
		await look(page, info, size, "player-card");

		await link.click();
		await expect(title(page, "Moderator application")).toBeVisible();
		await expect(page).toHaveURL(/\/apply\/moderator$/);
		await context.close();
	});

	test(`apply as a moderator who misses one line (#1509, ${size.width})`, async ({
		browser,
	}, info) => {
		const { context, page } = await openAs(browser, "modNew", size);
		const checks = await adminChecks(page);
		const missed = checks.filter((c) => !c.met);
		expect(missed.map((c) => c.key)).toEqual(["moderatorDays"]);
		const { have, label, need } = missed[0] as Check;
		expect(need - have).toBe(DAYS_SHORT);
		const met = checks.length - 1;

		await page.goto("/apply");
		const card = adminCard(page);
		await expect(card).toContainText(
			`${met} of ${checks.length} requirements met. Open the form to see what's left.`
		);
		await center(card);
		await look(page, info, size, "missing-card");

		await card
			.getByRole("link", { exact: true, name: "Apply for admin" })
			.click();
		await expect(title(page, "Admin application")).toBeVisible();
		const list = page.getByRole("region", {
			exact: true,
			name: "Requirements for admin",
		});
		await expect(
			list.getByText(`${met} of ${checks.length} done`, { exact: true })
		).toBeVisible();
		await expect(list.getByRole("listitem")).toHaveCount(checks.length);
		const failed = list
			.getByRole("listitem")
			.filter({ hasText: "Still to do: " });
		await expect(failed).toHaveCount(1);
		await expect(failed).toContainText(label);
		await expect(failed).toContainText(
			`You've been on the staff team for ${have} days. ${DAYS_SHORT} days to go.`
		);
		await center(failed);
		await look(page, info, size, "missing-line");

		// Every pledge ticked, and it still can't be sent.
		await tickAll(page);
		await expect(
			page.getByText("Meet every requirement at the top to submit.")
		).toBeVisible();
		await expect(submitButton(page)).toBeDisabled();
		await center(submitButton(page));
		await look(page, info, size, "missing-submit");
		await context.close();
	});

	test(`apply as a moderator who meets every line (#1509, ${size.width})`, async ({
		browser,
	}, info) => {
		const { context, page } = await openAs(browser, "mod", size);
		const checks = await adminChecks(page);
		expect(checks.filter((c) => !c.met)).toEqual([]);

		await page.goto("/apply");
		const card = adminCard(page);
		await expect(card).toContainText("You meet every requirement.");
		await center(card);
		await look(page, info, size, "passing-card");

		await card
			.getByRole("link", { exact: true, name: "Apply for admin" })
			.click();
		await expect(title(page, "Admin application")).toBeVisible();
		await expect(page).toHaveURL(/\/apply\/admin$/);
		const list = page.getByRole("region", {
			exact: true,
			name: "You meet every admin requirement",
		});
		await expect(
			list.getByText(`${checks.length} of ${checks.length} done`, {
				exact: true,
			})
		).toBeVisible();
		await look(page, info, size, "passing-form");

		// The form is open to them, ticked or not. A pledge left out is named
		// under it (the empty answers keep the form from being sent).
		await expect(submitButton(page)).toBeEnabled();
		await tickAll(page);
		const pledge = page
			.locator("form")
			.filter({ has: submitButton(page) })
			.getByRole("checkbox")
			.first();
		await pledge.uncheck();
		await submitButton(page).click();
		const missing = page.getByText("Tick this to apply.", { exact: true });
		await expect(missing).toHaveCount(1);
		await expect(missing).toBeVisible();
		await expect(page).toHaveURL(/\/apply\/admin$/);
		await pledge.check();
		await expect(missing).toHaveCount(0);
		await center(submitButton(page));
		await look(page, info, size, "passing-submit");
		await context.close();
	});
}
