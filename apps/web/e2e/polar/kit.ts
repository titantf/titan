// What the card walk needs besides a browser: Polar's sandbox API, the demo
// database, the payment page and the customer portal. Test cards only.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import {
	type Browser,
	type BrowserContext,
	expect,
	type FrameLocator,
	type Page,
} from "@playwright/test";

import { BASE_URL, SCREENSHOT_DIR, WEB_DIR } from "../env";
import { routeDemoCdn } from "../fixtures";
import { signIn } from "../two-step/kit";

const POLAR_API = "https://sandbox-api.polar.sh/v1";
const SERVER_DIR = join(WEB_DIR, "..", "server");
const SHOTS = join(SCREENSHOT_DIR, "polar");
const RUN = Date.now().toString(36);
const ANSWER = /^answer=(.*)$/m;
const PAID = /\/success\?/;
const PORTAL = /sandbox\.polar\.sh\/.*portal/;
const STRIPE = 'iframe[title="Secure payment input frame"]';

/** Stripe's test cards. */
export const CARD = {
	/** Can be saved; every later charge on it is refused. */
	refused: "4000000000000341",
	works: "4242424242424242",
} as const;

export const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
/** Mail and webhooks: seconds, with room for one retry. */
export const SOON = { intervals: [1000, 2000], timeout: 90_000 };
/** Polar makes the order of a renewal 15 minutes after the period ends. */
export const RENEWAL = { intervals: [15_000], timeout: 30 * 60_000 };

const SIZES = {
	"390": { height: 844, width: 390 },
	"1440": { height: 900, width: 1440 },
} as const;

/* ------------------------------ demo database ----------------------------- */

/** The demo database for a few lines of server code; `user` is KEY's. */
const PRELUDE = `
	const { ENV } = await import("./src/env.server");
	const { assertTestSessionsAllowed } = await import(
		"./src/scripts/lib/test-session"
	);
	assertTestSessionsAllowed(ENV);
	const db = await import("@hype/db");
	const { DEMO_PEOPLE, demoSteamId } = await import(
		"./src/scripts/seed-demo/data"
	);
	await db.createDb(ENV);
	const index = DEMO_PEOPLE.findIndex((p) => p.key === process.env.KEY);
	const user = await db.UserModel.findOne({ steamId: demoSteamId(index) });
	const say = (value) => console.log("\\nanswer=" + JSON.stringify(value));
`;
const END = `
	await db.mongoose.disconnect();
	process.exit(0);
`;
/** A player who never had Titan+, with a confirmed contact address. */
const FRESH_PLAYER = `
	const userId = user._id;
	await db.DonationModel.deleteMany({ userId });
	await db.PromotionClaimModel.deleteMany({ userId });
	await db.UserModel.updateOne(
		{ _id: userId },
		{ $set: { ageBracket: process.env.AGE } }
	);
	const address = process.env.ADDRESS;
	await db.ProfileModel.updateOne(
		{ userId },
		{ $set: { contactEmail: address }, $unset: { plusUntil: 1 } }
	);
	await db.EmailAddressModel.updateOne(
		{ userId },
		{ $set: { address, verifiedAt: new Date() } },
		{ upsert: true }
	);
	say(String(userId));
`;
const READ_PAYMENTS = `
	const userId = user._id;
	const [payments, subscription, receipts] = await Promise.all([
		db.PaymentOrderModel.find({ userId, slug: "titan-plus" })
			.sort({ createdAt: 1 })
			.lean(),
		db.PlusSubscriptionModel.findOne({ userId }).sort({ createdAt: -1 }).lean(),
		db.EmailOutboxModel.countDocuments({ kind: "receipt", userId }),
	]);
	say({ payments, receipts, subscription });
`;

function inDatabase<T>(
	key: string,
	code: string,
	extra: Record<string, string> = {}
): T {
	const result = spawnSync("bun", ["-e", `${PRELUDE}${code}${END}`], {
		cwd: SERVER_DIR,
		encoding: "utf8",
		env: { ...process.env, ...extra, HYPE_TEST_SESSIONS: "true", KEY: key },
	});
	const answer = ANSWER.exec(result.stdout ?? "")?.[1];
	if (result.status !== 0 || !answer) {
		throw new Error(`database of ${key}: ${result.stdout}${result.stderr}`);
	}
	return JSON.parse(answer) as T;
}

export interface Payment {
	amountCents: number;
	billingReason: string;
	polarOrderId: string;
	refundedCents: number;
	status: string;
}

export interface CardState {
	payments: Payment[];
	receipts: number;
	subscription: {
		cancelAtPeriodEnd: boolean;
		polarSubscriptionId: string;
		revokedAt?: string;
		status: string;
	} | null;
}

/** What the site has stored about the card payments of a demo player. */
export const cardState = (key: string): CardState =>
	inDatabase<CardState>(key, READ_PAYMENTS);

/* --------------------------------- players -------------------------------- */

export interface Player {
	context: BrowserContext;
	email: string;
	key: string;
	page: Page;
	userId: string;
}

/** Signs in a demo player who never had Titan+. */
export async function newPlayer(
	browser: Browser,
	key: string,
	age: "18plus" | "under18" = "18plus"
): Promise<Player> {
	const email = `e2e-${RUN}-${key}@titan.tf`;
	const userId = inDatabase<string>(key, FRESH_PLAYER, {
		ADDRESS: email,
		AGE: age,
	});
	const context = await browser.newContext({ baseURL: BASE_URL });
	await signIn(context, key);
	const page = await context.newPage();
	await routeDemoCdn(page);
	return { context, email, key, page, userId };
}

interface PlusStatus {
	active: boolean;
	firstTimeOffer: boolean;
	plusUntil: string | null;
}

/** The player's Titan+, as the site tells it. */
export async function plusOf(player: Player): Promise<PlusStatus> {
	const res = await player.page.request.get("/api/commerce/plus");
	expect(res.status()).toBe(200);
	const { status } = (await res.json()) as { status: PlusStatus };
	return status;
}

/** When Titan+ ends, in ms; 0 without Titan+. */
export async function plusUntil(player: Player): Promise<number> {
	const { active, plusUntil: until } = await plusOf(player);
	return active && until ? Date.parse(until) : 0;
}

/* ---------------------------------- Polar --------------------------------- */

export async function polar<T>(
	method: "DELETE" | "GET" | "PATCH" | "POST",
	path: string,
	body?: unknown
): Promise<T> {
	const res = await fetch(`${POLAR_API}${path}`, {
		body: body === undefined ? null : JSON.stringify(body),
		headers: {
			authorization: `Bearer ${process.env.POLAR_ACCESS_TOKEN}`,
			"content-type": "application/json",
		},
		method,
	});
	const text = await res.text();
	if (!res.ok) {
		throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
	}
	return (text ? JSON.parse(text) : null) as T;
}

interface Delivery {
	http_code: number | null;
	succeeded: boolean;
	webhook_event: { id: string; payload: string | null; type: string };
}

/** The times Polar sent us `type` about `id`, newest first. */
export async function deliveries(
	type: string,
	id: string
): Promise<Delivery[]> {
	const { items } = await polar<{ items: Delivery[] }>(
		"GET",
		`/webhooks/deliveries?endpoint_id=${process.env.POLAR_E2E_ENDPOINT}&limit=100`
	);
	return items.filter(
		(item) =>
			item.webhook_event.type === type &&
			item.webhook_event.payload?.includes(id)
	);
}

/** Ends the running period in a moment, so that Polar renews. */
export const renewNow = (subscriptionId: string) =>
	polar("PATCH", `/subscriptions/${subscriptionId}`, {
		current_billing_period_end: new Date(Date.now() + 75_000).toISOString(),
	});

/* ----------------------------- pages of Polar ----------------------------- */

async function fillCard(frame: FrameLocator, number: string) {
	await frame.getByLabel("Card number").fill(number);
	await frame.getByLabel("Expiration date").fill("12 / 34");
	await frame.getByLabel("Security code").fill("123");
}

/** /plus → Subscribe → Polar's payment page, not paid yet. */
export async function openCheckout(player: Player) {
	const { page } = player;
	await page.goto("/plus");
	await page.getByRole("button", { exact: true, name: "Subscribe" }).click();
	await page.waitForURL(/sandbox\.polar\.sh\/checkout/, { timeout: 60_000 });
	const email = page.getByRole("textbox", { name: "Email" });
	await expect(email).toBeVisible({ timeout: 60_000 });
}

/** Subscribes with a test card, and waits until Titan+ is on. */
export async function subscribe(player: Player, country: string) {
	const { page } = player;
	await openCheckout(player);
	await page.getByRole("textbox", { name: "Email" }).fill(player.email);
	await page
		.locator('select[autocomplete="billing country"]')
		.selectOption(country);
	await fillCard(page.frameLocator(STRIPE).first(), CARD.works);
	await page
		.getByRole("textbox", { name: "Cardholder name" })
		.fill("Test Player");
	const pay = page.getByRole("button", { name: "Subscribe now" });
	await expect(pay).toBeEnabled({ timeout: 30_000 });
	await pay.click();
	await page.waitForURL(PAID, { timeout: 120_000 });
	await expect.poll(() => plusUntil(player), SOON).toBeGreaterThan(Date.now());
}

/** Billing → "Manage or cancel" → Polar's customer portal. */
export async function openPortal({ page }: Player) {
	await page.goto("/billing");
	await page.getByRole("button", { name: "Manage or cancel" }).click();
	await page.waitForURL(PORTAL, { timeout: 60_000 });
}

/** Saves a card in the portal: Polar uses the newest one from then on. */
export async function addCard(player: Player, number: string) {
	const { page } = player;
	await openPortal(player);
	await page.getByRole("link", { exact: true, name: "Billing" }).click();
	await page.getByRole("button", { name: "Add payment method" }).click();
	const dialog = page
		.locator("iframe")
		.filter({ visible: true })
		.last()
		.contentFrame();
	await fillCard(dialog.frameLocator(STRIPE).first(), number);
	await dialog.getByRole("button", { name: "Add payment method" }).click();
	await expect(page.getByText(number.slice(-4))).toBeVisible({
		timeout: 60_000,
	});
}

/** Cancels at the end of the month, the way a player does it. */
export async function cancelInPortal(player: Player) {
	const { page } = player;
	await openPortal(player);
	await page
		.getByRole("button", { name: "Manage subscription" })
		.first()
		.click();
	await page.getByRole("button", { name: "Cancel subscription" }).click();
	// The second dialog asks why; no reason is needed.
	await expect(
		page.getByRole("button", { name: "Keep subscription" })
	).toBeVisible();
	await page
		.getByRole("button", { name: "Cancel subscription" })
		.last()
		.click();
}

/* ------------------------------- screenshots ------------------------------ */

/** The page as it is now, light and dark, on a desktop and on a phone. */
export async function shoot(page: Page, name: string) {
	mkdirSync(SHOTS, { recursive: true });
	const before = page.viewportSize() ?? SIZES["1440"];
	for (const theme of ["dark", "light"] as const) {
		// As another tab would tell it: the page keeps its state.
		await page.evaluate((value) => {
			window.localStorage.setItem("theme", value);
			window.dispatchEvent(
				new StorageEvent("storage", { key: "theme", newValue: value })
			);
		}, theme);
		await expect(page.locator("html")).toHaveClass(new RegExp(theme));
		for (const [width, size] of Object.entries(SIZES)) {
			await page.setViewportSize(size);
			await page.waitForTimeout(400);
			await page.screenshot({
				animations: "disabled",
				path: join(SHOTS, `${name}-${theme}-${width}.png`),
			});
		}
	}
	await page.setViewportSize(before);
}
