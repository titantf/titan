// More forms whose answer is lost, or that an other tab changed meanwhile, on a
// desktop and a phone, with pictures: a signed-in device (#5190), the Titan+
// profile and the Steam trade URL (#5191), a server order (#5193), the chat of
// a live trade (#5199), the pictures of a submission (#5200) and a buy order
// (#5204).
import { type Browser, expect, type Page, test } from "@playwright/test";

import { DEMO_CDN } from "../env";
import { type Api, clearRewards, me, runId } from "../flows/helpers";
import { quietNetwork } from "../quiet-network";
import { inDatabase, signIn } from "../two-step/kit";
import { centre, pressAbove } from "./forum-kit";
import {
	openScreen,
	pressToOpen,
	type Screen,
	SLOW,
	type Width,
	write,
} from "./kit";
import {
	countMine,
	loseNextAnswer,
	shootAt,
	UNKNOWN,
	walk,
} from "./lost-answer";

/** Demo players of no other walk here: their own sessions and settings. */
const PLAYER = "u20";
const PARTNER = "u21";
const SESSIONS = "/api/core/sessions";
const SETTINGS = "/api/core/settings";
const ORDERS = "/api/market/orders";
const TABLES = "/api/market/live-trades";
const SPONSORED = "/api/support/startups";
const INVOICE = /\/servers\/sponsored\/invoices\/\d+\?created=1$/;
/** The box of the live chat; its tab counts new lines after the name. */
const CHAT_BOX = /^Message to /;
const CHAT_TAB = /^Chat/;
/** Steam's own number for the first account. */
const FIRST_ACCOUNT = BigInt("76561197960265728");
const [OLD_BANNER, NEW_BANNER, ADDED] = ["00", "01", "03"].map(
	(name) => `${DEMO_CDN}/avatars/${name}.svg`
) as [string, string, string];
/** One dot, enough for a file that is a picture. */
const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
	"base64"
);
const GIVE_PLUS = `
	await db.ProfileModel.updateOne(
		{ userId: user._id },
		{ $set: { plusUntil: new Date(Date.now() + 30 * 24 * 60 * 60_000) } }
	);
`;

// The same players write in several of these tests.
test.describe.configure({ mode: "default" });

/** A demo account by its key, on this screen: a new session every time. */
async function become({ api, context }: Screen, key: string) {
	await signIn(context, key);
	await clearRewards(api);
}

walk(
	"a revoked device leaves the list when the answer is lost",
	"user",
	async (screen) => {
		const { api, page, press } = screen;
		await become(screen, PLAYER);
		await signIn(screen.context, PLAYER);
		const name = `Old laptop ${runId()}`;
		const list = await api.get<{ items: { current: boolean; id: string }[] }>(
			SESSIONS
		);
		const other = list.body.items.find(({ current }) => !current);
		await write(api, "PATCH", `${SESSIONS}/${other?.id}`, { name });

		await page.goto("/settings/sessions");
		const row = page
			.locator("main div.flex-wrap")
			.filter({ hasText: name })
			.last();
		await expect(row).toBeVisible(SLOW);
		await shootAt(screen, row, "5190-before");
		await loseNextAnswer(page, `${SESSIONS}/${other?.id}`, "DELETE");
		const ask = page.getByRole("alertdialog", { name: "Revoke session?" });
		await pressToOpen(
			screen,
			row.getByRole("button", { name: "Revoke session" }),
			ask
		);
		await press(ask.getByRole("button", { exact: true, name: "Revoke" }));
		await expect(page.getByText(UNKNOWN).first()).toBeVisible(SLOW);
		await expect(page.locator("main").getByText(name)).toHaveCount(0, SLOW);
		await screen.shoot("5190-gone");
		expect(await countMine(api, SESSIONS, name)).toBe(0);
	}
);

walk(
	"the Titan+ profile saves only what was changed in this tab",
	"user",
	async (screen) => {
		const { api, page, press } = screen;
		inDatabase("give Titan+", GIVE_PLUS, { KEY: PLAYER });
		await become(screen, PLAYER);
		const plus = `${SETTINGS}/plus`;
		await write(api, "PATCH", plus, { background: OLD_BANNER, customUrl: "" });
		await page.goto("/settings/general");
		const url = page.locator("#custom-url");
		const banner = page.locator("#banner");
		await expect(banner).toHaveValue(OLD_BANNER, SLOW);
		await quietNetwork(page, 6000);

		// Another tab picks a new banner; this one only types an address.
		await write(api, "PATCH", plus, { background: NEW_BANNER });
		const address = `sandvich${runId()}`;
		await url.fill(address);
		const sent = page.waitForRequest(
			(req) => req.method() === "PATCH" && new URL(req.url()).pathname === plus
		);
		// The card of the plain profile above it has the same button.
		const save = page
			.locator("#plus-profile")
			.getByRole("button", { exact: true, name: "Save profile" });
		await centre(save);
		await press(save);
		expect((await sent).postDataJSON()).toEqual({ customUrl: address });
		await expect(banner).toHaveValue(NEW_BANNER, SLOW);
		await expect(url).toHaveValue(address);
		await shootAt(screen, url, "5191-both-kept");
		const saved = await api.get<{
			plus: { background: string; customUrl: string };
		}>(SETTINGS);
		expect(saved.body.plus).toMatchObject({
			background: NEW_BANNER,
			customUrl: address,
		});
	}
);

walk(
	"the Steam trade URL field follows the saved one",
	"user",
	async (screen) => {
		const { api, page, press } = screen;
		await become(screen, PLAYER);
		const privacy = `${SETTINGS}/privacy`;
		await write(api, "PATCH", privacy, { tradeUrl: "" });
		await page.goto("/settings/privacy");
		const field = page.locator("#steam-trade-url");
		await expect(field).toHaveValue("", SLOW);
		await quietNetwork(page, 6000);

		// Another tab saves it; the next save here reads the settings again.
		const { profile } = await me(api);
		const partner = String(BigInt(profile.steamId) - FIRST_ACCOUNT);
		await write(api, "PATCH", privacy, {
			tradeUrl: `https://steamcommunity.com/tradeoffer/new/?partner=${partner}&token=abcd1234`,
		});
		const ask = page.getByRole("alertdialog", {
			name: "Regenerate trade URL?",
		});
		const again = page.getByRole("button", { exact: true, name: "Regenerate" });
		await centre(again.first());
		await pressToOpen(screen, again.first(), ask);
		await press(ask.getByRole("button", { exact: true, name: "Regenerate" }));
		await expect(field).toHaveValue(new RegExp(`partner=${partner}`), SLOW);
		await shootAt(screen, field, "5191-trade-url");
	}
);

/** Every picture sent waits for `letGo`, and is then stored as ADDED. */
async function slowStorage(page: Page, letGo: () => Promise<void>) {
	await page.route("**/api/media/uploads/status", (route) =>
		route.fulfill({
			json: {
				enabled: true,
				limits: {
					animatedBytes: 5_000_000,
					perDay: 100,
					perHour: 30,
					stillBytes: 8_000_000,
				},
			},
		})
	);
	await page.route("**/api/media/uploads", async (route) => {
		await letGo();
		await route.fulfill({
			json: {
				animated: false,
				bytes: PNG.length,
				height: 64,
				id: "added",
				type: "image/webp",
				url: ADDED,
				width: 64,
			},
			status: 201,
		});
	});
}

walk(
	"a picture on its way lands in its own row, or in none",
	"user",
	async (screen) => {
		const { page, press } = screen;
		let gate = Promise.withResolvers<void>();
		await slowStorage(page, () => gate.promise);
		await page.goto("/workshop/new");
		const cell = (name: string, row: number) =>
			page.getByLabel(`${name} (row ${row})`, { exact: true });
		const add = page.getByRole("button", {
			exact: true,
			name: "Add screenshot",
		});
		const removes = page.getByRole("button", {
			exact: true,
			name: "Remove row",
		});
		const send = async (row: number) => {
			const request = page.waitForRequest(
				(req) => new URL(req.url()).pathname === "/api/media/uploads"
			);
			await cell("Title", row)
				.locator("xpath=..")
				.locator('input[type="file"]')
				.setInputFiles({
					buffer: PNG,
					mimeType: "image/png",
					name: "shot.png",
				});
			await request;
		};
		await expect(add).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await centre(add);
		await pressToOpen(screen, add, cell("Title", 1));
		await press(add);
		await cell("Title", 1).fill("The gate");
		await cell("Title", 2).fill("The tower");

		// The first row goes while the second one's picture is on its way.
		await send(2);
		await press(removes.first());
		await expect(cell("Title", 1)).toHaveValue("The tower");
		await expect(cell("Title", 2)).toHaveCount(0);
		await cell("Description", 1).fill("Seen from the hill");
		gate.resolve();
		await expect(cell("Image", 1)).toHaveValue(ADDED, SLOW);
		await expect(cell("Title", 1)).toHaveValue("The tower");
		await expect(cell("Description", 1)).toHaveValue("Seen from the hill");
		await shootAt(screen, cell("Title", 1), "5200-right-row");

		// A row that goes takes its picture along.
		gate = Promise.withResolvers<void>();
		await press(add);
		await cell("Title", 2).fill("The bridge");
		await send(2);
		await press(removes.nth(1));
		await press(add);
		await expect(cell("Title", 2)).toHaveValue("");
		const stored = page.waitForResponse(
			(res) => new URL(res.url()).pathname === "/api/media/uploads"
		);
		gate.resolve();
		await stored;
		await page.waitForTimeout(1500);
		await expect(cell("Image", 1)).toHaveValue(ADDED);
		await expect(cell("Image", 2)).toHaveValue("");
		await shootAt(screen, cell("Title", 2), "5200-no-row");
	}
);

/** Both players at one table, as after an invite that was taken. */
async function sitDown(host: Screen, guest: Screen): Promise<string> {
	// Only a player with an open page can be invited.
	for (const { page } of [host, guest]) {
		await page.goto("/trading/live");
	}
	const url = await guest.api.get<{ partner: string; secret: string }>(
		"/api/market/trades/url"
	);
	let table = "";
	await expect(async () => {
		const invite = await host.api.send<{ id: string }>("POST", TABLES, {
			player: `https://titan.tf/trading/new?${new URLSearchParams(url.body)}`,
		});
		expect(invite.status, JSON.stringify(invite.body)).toBe(201);
		table = invite.body.id;
	}).toPass({ intervals: [3000], timeout: 45_000 });
	await write(guest.api, "POST", `${TABLES}/${table}/actions`, {
		type: "accept",
	});
	return table;
}

async function openGuest(browser: Browser, width: Width) {
	const guest = await openScreen(browser, "user2", width);
	await become(guest, PARTNER);
	return guest;
}

walk(
	"a trade chat line whose answer was lost is said once",
	"user",
	async (screen, width) => {
		const { api, page, press } = screen;
		await become(screen, PLAYER);
		const browser = screen.context.browser();
		if (!browser) {
			throw new Error("no browser");
		}
		const guest = await openGuest(browser, width);
		const table = await sitDown(screen, guest);
		await page.goto(`/trading/live/${table}`);
		const box = page.getByLabel(CHAT_BOX);
		if (width === "phone") {
			await pressToOpen(
				screen,
				page.getByRole("button", { name: CHAT_TAB }),
				box
			);
		}
		await expect(box).toBeEnabled(SLOW);
		await quietNetwork(page, 3000);
		const log = page.getByRole("log");
		const send = page.getByRole("button", {
			exact: true,
			name: "Send message",
		});
		const words = `My hat for your hat ${runId()}`;
		await loseNextAnswer(page, `${TABLES}/${table}/messages`);
		await box.fill(words);
		await press(send);
		// The words come back into the box, to be sent again.
		await expect(page.getByText(UNKNOWN).first()).toBeVisible(SLOW);
		await expect(box).toHaveValue(words);
		await shootAt(screen, box, "5199-back-in-the-box");
		await press(send);
		await expect(box).toHaveValue("");
		await expect(log.getByText(words)).toHaveCount(1, SLOW);
		await page.waitForTimeout(3000);
		await expect(log.getByText(words)).toHaveCount(1);

		// Saying the same twice on purpose still shows twice.
		await box.fill(words);
		await press(send);
		await expect(log.getByText(words)).toHaveCount(2, SLOW);
		await shootAt(screen, box, "5199-said-twice");
		await write(api, "POST", `${TABLES}/${table}/actions`, { type: "cancel" });
		await guest.context.close();
	}
);

const invoices = async (api: Api) =>
	(await api.get<{ items: unknown[] }>(`${SPONSORED}/invoices`)).body.items
		.length;

walk(
	"a server order says what is missing and is placed once",
	"user",
	async (screen) => {
		const { api, page, press } = screen;
		await become(screen, PLAYER);
		const before = await invoices(api);
		await page.goto("/servers/sponsored/order");
		const mode = page.locator("#o-gamemode");
		await expect(mode).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await mode.fill("   ");
		await pressAbove(screen, "Create order");
		const missing = page
			.locator("main form")
			.getByText("This field is required.", { exact: true });
		await expect(missing.first()).toBeVisible(SLOW);
		await expect(mode).toHaveAttribute("aria-invalid", "true");
		await shootAt(screen, mode, "5193-what-is-missing");

		const region = page.locator("#o-region");
		const option = page.getByRole("option").first();
		await centre(region);
		await pressToOpen(screen, region, option);
		await press(option);
		await page.locator("#o-slots").fill("24");
		await mode.fill("Freak Fortress");
		const files = page.locator("#o-files");
		await files.fill(`vsh_2fortdesk_v8 ${runId()}`);
		await expect(missing).toHaveCount(0);

		await loseNextAnswer(page, `${SPONSORED}/orders`);
		await pressAbove(screen, "Create order");
		const unsure = page.getByText(
			"No answer came back, so your order may already be placed."
		);
		await expect(unsure).toBeVisible(SLOW);
		await shootAt(screen, unsure, "5193-no-answer");
		expect(await invoices(api)).toBe(before + 1);

		// Also after a refresh, which brings back what was typed.
		await page.reload();
		await expect(mode).toHaveValue("Freak Fortress", SLOW);
		await quietNetwork(page, 6000);
		await pressAbove(screen, "Create order");
		await page.waitForURL(INVOICE, SLOW);
		await screen.shoot("5193-one-order");
		expect(await invoices(api)).toBe(before + 1);
	}
);

walk(
	"a buy order whose answer was lost keeps its window and is placed once",
	"user2",
	async (screen) => {
		const { api, page, press } = screen;
		const found = await api.get<{ items: { id: string; name: string }[] }>(
			"/api/commerce/shop/items?search=Kaleidoscope%20Trail"
		);
		const itemId = found.body.items[0]?.id ?? "";
		const mine = async () =>
			(
				await api.get<{ items: { id: string }[] }>(`${ORDERS}/mine?limit=50`)
			).body.items.filter((order) => JSON.stringify(order).includes(itemId));
		const cancelAll = async () => {
			for (const { id } of await mine()) {
				await write(api, "POST", `${ORDERS}/${id}/cancel`);
			}
		};
		await cancelAll();
		await page.goto(`/market/${itemId}`);
		const dialog = page.getByRole("dialog", { name: "Place a buy order" });
		const open = page
			.locator("main")
			.getByRole("button", { exact: true, name: "Place buy order" })
			.first();
		await expect(open).toBeVisible(SLOW);
		await centre(open);
		await pressToOpen(screen, open, dialog);
		const price = dialog.locator("#order-price");
		await price.fill("0.01");
		await loseNextAnswer(page, ORDERS);
		const place = dialog.locator('button[type="submit"]');
		await press(place);
		await expect(page.getByText(UNKNOWN).first()).toBeVisible(SLOW);
		await expect(dialog).toBeVisible();
		await expect(price).toHaveValue("0.01");
		await expect(place).toBeEnabled(SLOW);
		await screen.shoot("5204-still-open");
		await press(place);
		await expect(dialog).toBeHidden(SLOW);
		expect(await mine()).toHaveLength(1);
		await screen.shoot("5204-one-order");
		await cancelAll();
	}
);
