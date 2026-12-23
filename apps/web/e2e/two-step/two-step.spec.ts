// Staff two-step sign-in from an account with nothing set up to a lost phone
// (#484), with the real server script. It switches the rule on for the whole
// site, so it runs alone, never next to the other suites
// (playwright.config.ts):
//   E2E_TWO_STEP=1 bun run test:e2e -- --project two-step
import { randomUUID } from "node:crypto";

import {
	type BrowserContext,
	type BrowserContextOptions,
	expect,
	type Page,
	test,
} from "@playwright/test";

import { BASE_URL } from "../env";
import { routeDemoCdn } from "../fixtures";
import { loadSeedIds } from "../routes";
import {
	AuthenticatorApp,
	addPasskeyDevice,
	ageSessions,
	confirmEmail,
	expectState,
	mailedCode,
	shoot,
	signIn,
	twoStepScript,
} from "./kit";

/** Demo accounts (scripts/seed-demo/data.ts): owner, admin, mod, a player. */
const OWNER = { key: "root", steamId: "76561198860265729" };
const ADMIN = { key: "u02", name: "Halcyon" };
const MOD = { key: "u03" };
const PLAYER = { key: "u06" };
const PHONE: BrowserContextOptions = {
	hasTouch: true,
	isMobile: true,
	viewport: { height: 844, width: 390 },
};
const SECURITY = "/settings/security";
const RECOVERY_CODE = /^[A-Z0-9]{5}-[A-Z0-9]{5}$/;
const CONSOLE = /^[^?]+\/admin(?:\/|$)/;
const TEAM = /^[^?]+\/admin\/staff$/;
const TO_TWO_STEP = /\/two-step\?next=/;
const BACK_TO_SETUP = /two-step/;
const LOCK = /^(?:Lock|Unlock)$/;
const LOCK_DONE = /^(?:Locked|Unlocked)\. /;
const SETUP_TITLE = "Set up two-step sign-in";
const FIRST_SETUP_TITLE = "Set up two-step sign-in first";

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

interface Seat {
	context: BrowserContext;
	page: Page;
}
interface Refusal {
	error: { code: string; details: { action: string } };
}
const seats: Seat[] = [];
let owner: Seat;
let admin: Seat;
let mod: Seat;
let player: Seat;
let ownerApp: AuthenticatorApp;
let ownerCodes: string[];

const button = (page: Page, name: string) =>
	page.getByRole("button", { exact: true, name });
const heading = (page: Page, name: string) =>
	page.getByRole("heading", { exact: true, name });

test.beforeAll(async ({ browser }) => {
	const open = async (
		key: string,
		options: BrowserContextOptions = {}
	): Promise<Seat> => {
		const context = await browser.newContext({ baseURL: BASE_URL, ...options });
		await signIn(context, key);
		const page = await context.newPage();
		await routeDemoCdn(page);
		const seat = { context, page };
		seats.push(seat);
		return seat;
	};
	owner = await open(OWNER.key);
	admin = await open(ADMIN.key);
	mod = await open(MOD.key, PHONE);
	player = await open(PLAYER.key);
	await addPasskeyDevice(mod.page);
});

test.afterAll(async () => {
	twoStepScript("--off");
	await Promise.all(seats.map((seat) => seat.context.close()));
});

/** The recovery codes on screen; ticks "saved" and goes on. */
async function saveCodes(page: Page, shot?: string): Promise<string[]> {
	await expect(heading(page, "Save your recovery codes")).toBeVisible();
	const codes = await page.getByText(RECOVERY_CODE).allTextContents();
	expect(codes).toHaveLength(10);
	if (shot) {
		await shoot(page, shot);
	}
	await page.getByRole("checkbox", { name: "I saved these codes" }).click();
	await button(page, "Continue").click();
	return codes;
}

/** Connects an authenticator app on the setup page the person is on. */
async function connectApp(page: Page, shots = false) {
	const started = page.waitForResponse((res) =>
		res.url().endsWith("/two-step/app/start")
	);
	await button(page, "Use an authenticator app").click();
	const { key } = (await (await started).json()) as { key: string };
	const app = new AuthenticatorApp(key);
	await expect(heading(page, "Connect your authenticator app")).toBeVisible();
	if (shots) {
		await shoot(page, "03-connect-app");
	}
	await page.getByLabel("6-digit code for titan.tf").fill(await app.code());
	const codes = await saveCodes(page, shots ? "04-recovery-codes" : undefined);
	return { app, codes };
}

/** A new sign-in, then a staff page behind the owner's app. */
async function ownerOpens(path: string) {
	await signIn(owner.context, OWNER.key);
	await owner.page.goto(path);
	await owner.page
		.getByLabel("6-digit code from your")
		.fill(await ownerApp.code());
	await expect(owner.page).not.toHaveURL(TO_TWO_STEP);
}

test("an owner with nothing set up does it on the spot and goes on", async () => {
	expect(twoStepScript("--on")).toContain("switched on");
	const { page } = owner;
	await expectState(page, "setup");
	await page.goto("/");
	await expect(
		page.getByText("Set up two-step sign-in to use staff tools")
	).toBeVisible();
	await shoot(page, "01-banner");

	await page.goto("/admin/staff");
	await expect(page).toHaveURL(TO_TWO_STEP);
	await expect(heading(page, SETUP_TITLE)).toBeVisible();
	await expect(heading(page, "Choose your second step")).toBeVisible();
	await shoot(page, "02-setup-page");
	({ app: ownerApp, codes: ownerCodes } = await connectApp(page, true));
	await expect(page).toHaveURL(TEAM);
	await expect(page.getByRole("table", { name: "Team" })).toBeVisible();
	await expectState(page, "ok");
	await page.goto(SECURITY);
	await expect(page.getByText("On", { exact: true }).first()).toBeVisible();
	await shoot(page, "05-security-on");
});

test("a moderator on a phone: Steam again first, then a passkey", async () => {
	const { context, page } = mod;
	await expectState(page, "setup");
	ageSessions(MOD.key);
	await page.goto("/admin");
	await expect(page).toHaveURL(TO_TWO_STEP);
	const steam = page.getByRole("link", { name: "Sign in with Steam again" });
	await expect(steam).toBeVisible();
	await expect(steam).toHaveAttribute("href", BACK_TO_SETUP);
	await expect(button(page, "Use a passkey")).toHaveCount(0);
	await shoot(page, "06-steam-again");

	// Steam's own page stays out of the walk: a new session stands in for it.
	await signIn(context, MOD.key);
	await page.reload();
	await button(page, "Use a passkey").click();
	await saveCodes(page);
	await expect(page).toHaveURL(CONSOLE);
	await page.goto(SECURITY);
	await expect(
		page.getByRole("button", { name: "Remove the passkey" })
	).toBeVisible();
	await shoot(page, "07-passkey-on");
});

test("a moderation button on a post opens the setup, then does its work", async () => {
	const { context, page } = admin;
	await signIn(context, ADMIN.key);
	await expectState(page, "setup");
	await page.goto(`/forum/thread/${loadSeedIds().routes["forum/thread/[id]"]}`);
	await button(page, "Staff actions").click();
	await page.getByRole("menuitem", { name: LOCK }).click();
	await expect(heading(page, FIRST_SETUP_TITLE)).toBeVisible();
	await shoot(page, "08-setup-first");

	const opened = context.waitForEvent("page");
	await page.getByRole("link", { name: "Set it up" }).click();
	const tab = await opened;
	await expect(page.getByText("Finish it in the other tab.")).toBeVisible();
	await expect(heading(tab, SETUP_TITLE)).toBeVisible();
	await connectApp(tab);
	await expect(heading(tab, "Staff tools are open")).toBeVisible();
	await shoot(tab, "09-staff-tools-open");
	await tab.close();

	await expect(page.getByText(LOCK_DONE)).toBeVisible({ timeout: 20_000 });
	await expect(heading(page, FIRST_SETUP_TITLE)).toHaveCount(0);
});

test("new staff with a confirmed email also need the code from their inbox", async () => {
	const who = await player.page.request.get("/api/core/me");
	const { user } = (await who.json()) as { user: { id: string } };
	const makeMod = () =>
		owner.page.request.put(`/api/admin/staff/${user.id}`, {
			data: { nickname: "", role: "mod" },
			headers: { "idempotency-key": randomUUID(), origin: BASE_URL },
		});
	await ownerOpens("/admin");
	const refused = await makeMod();
	expect(refused.status()).toBe(403);
	const { error } = (await refused.json()) as Refusal;
	expect(error.code).toBe("TWO_STEP_REQUIRED");
	const { action } = error.details;
	const confirmed = await owner.page.request.post(
		"/api/core/two-step/confirm",
		{
			data: { action, code: await ownerApp.code(), kind: "app" },
			headers: { "idempotency-key": randomUUID(), origin: BASE_URL },
		}
	);
	expect(confirmed.status()).toBe(200);
	expect((await makeMod()).status()).toBe(200);
	confirmEmail(PLAYER.key, "new.staff@mail.example");

	const { context, page } = player;
	await signIn(context, PLAYER.key);
	await expectState(page, "setup");
	await page.goto("/admin");
	await expect(heading(page, "Confirm your email")).toBeVisible();
	await expect(page.getByText("n•••@mail.example")).toBeVisible();
	await expect(button(page, "Use an authenticator app")).toHaveCount(0);
	await shoot(page, "10-confirm-email");
	await button(page, "Send the code").click();
	const field = page.getByLabel("Code from the email");
	await expect(field).toBeVisible();
	await shoot(page, "11-email-code");
	await field.fill("AAAAA-22222");
	await button(page, "Continue").click();
	await expect(field).toHaveAttribute("aria-invalid", "true");

	// The link in the mail opens its own tab and still knows the way.
	const tab = await context.newPage();
	await routeDemoCdn(tab);
	const code = mailedCode(PLAYER.key);
	await tab.goto(`/two-step#code=${code}`);
	await expect(tab.getByLabel("Code from the email")).toHaveValue(code);
	await expect(tab).not.toHaveURL(new RegExp(code));
	await button(tab, "Continue").click();
	await connectApp(tab);
	await expect(tab).toHaveURL(CONSOLE);
	await tab.close();
});

test("a second device asks for the second step once", async () => {
	await signIn(owner.context, OWNER.key);
	await expectState(owner.page, "confirm");
	await owner.page.goto("/admin/staff");
	await expect(owner.page).toHaveURL(TO_TWO_STEP);
	const code = owner.page.getByLabel("6-digit code from your");
	await expect(code).toBeVisible();
	await shoot(owner.page, "12-confirm-app");
	await code.fill(await ownerApp.code());
	await expect(owner.page).toHaveURL(TEAM);

	await signIn(mod.context, MOD.key);
	await mod.page.goto("/admin");
	await expect(button(mod.page, "Use your passkey")).toBeVisible();
	await shoot(mod.page, "13-confirm-passkey");
	await button(mod.page, "Use your passkey").click();
	await expect(mod.page).toHaveURL(CONSOLE);
});

test("a recovery code opens the console once", async () => {
	const [first = ""] = ownerCodes;
	const use = async () => {
		await signIn(owner.context, OWNER.key);
		await owner.page.goto("/admin");
		await button(owner.page, "Use a recovery code").click();
		await owner.page.getByLabel("One of your recovery codes").fill(first);
	};
	await use();
	await shoot(owner.page, "14-recovery-code");
	await button(owner.page, "Use this recovery code").click();
	await expect(owner.page).toHaveURL(CONSOLE);

	await use();
	await button(owner.page, "Use this recovery code").click();
	await expect(
		owner.page.getByLabel("One of your recovery codes")
	).toHaveAttribute("aria-invalid", "true");
	await expect(owner.page).toHaveURL(TO_TWO_STEP);
});

test("a lost phone: an owner resets it and the person sets it up again", async () => {
	const { page } = owner;
	await ownerOpens("/admin/staff");
	await button(page, `Reset the two-step sign-in of ${ADMIN.name}`).click();
	await page.getByLabel("Reason").fill("Voice call, lost their phone");
	await shoot(page, "15-reset");
	await button(page, "Reset").click();
	await expect(page.getByText("This action asks every time.")).toBeVisible();
	await shoot(page, "16-confirm-action");
	await page.getByLabel("6-digit code from your").fill(await ownerApp.code());
	await expect(
		page.getByText(`Two-step sign-in of ${ADMIN.name} is reset`)
	).toBeVisible();

	await expectState(admin.page, "signed out");
	await signIn(admin.context, ADMIN.key);
	await admin.page.goto("/admin");
	await connectApp(admin.page);
	await expect(admin.page).toHaveURL(CONSOLE);
});

test("the only owner lost everything: the server step lets them back in", async () => {
	const { context, page } = owner;
	// Their inbox may be gone too: after the server step no code is needed.
	confirmEmail(OWNER.key, "owner@mail.example");
	const said = twoStepScript(
		"--reset",
		OWNER.steamId,
		"--reason",
		"lost phone"
	);
	expect(said).toContain("reset one root account");
	await expectState(page, "signed out");

	await signIn(context, OWNER.key);
	await expectState(page, "setup");
	await page.goto("/admin");
	const fresh = await connectApp(page);
	expect(fresh.codes).not.toContain(ownerCodes[1]);
	await expect(page).toHaveURL(CONSOLE);
	await shoot(page, "17-owner-back-in");
});
