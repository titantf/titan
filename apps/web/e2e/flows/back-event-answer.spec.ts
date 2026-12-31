// An event's page that the router kept shows, on Back, the answer that the
// player gave on the event's card in the meantime. The page never loads again.
import { expect, test } from "@playwright/test";

import { ROLE_USERS } from "../env";
import { quietNetwork } from "../quiet-network";
import { onlyLocal } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { clearRewards, openSession, runId } from "./helpers";

const SETTLE_MS = 2000;
const SLOW = { timeout: 30_000 };
const SAVED_ID = /event=([a-f0-9]{24})/;
const TITLE = `Back walk ${runId()}`;
const EXTRA = { HOST: ROLE_USERS.user2, KEY: ROLE_USERS.user, TITLE };

/** An event of HOST that starts in three hours, with no answers yet. */
const SEED = `
	const HOUR = 3_600_000;
	const host = await db.UserModel.findOne({
		steamId: demoSteamId(
			DEMO_PEOPLE.findIndex((p) => p.key === process.env.HOST)
		),
	});
	const event = await db.EventModel.create({
		canRegister: true,
		description: "One round of every payload map.",
		endAt: new Date(Date.now() + 5 * HOUR),
		hostId: host._id,
		hostSteamId: host.steamId,
		rsvpCounts: { maybe: 0, no: 0, yes: 0 },
		startAt: new Date(Date.now() + 3 * HOUR),
		title: process.env.TITLE,
	});
	console.log("event=" + event._id);
`;
const CLEAN = `
	const events = await db.EventModel.find({ title: process.env.TITLE });
	const eventId = { $in: events.map((event) => event._id) };
	await db.EventRegistrationModel.deleteMany({ eventId });
	await db.EventModel.deleteMany({ _id: eventId });
`;

test.afterAll(() => {
	inDatabase("take the event away", CLEAN, EXTRA);
});

test("Back to an event shows the answer given on its card", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	onlyLocal();
	const { api, context, page } = await openSession(browser, "user");
	await clearRewards(api);
	const id = SAVED_ID.exec(inDatabase("an event", SEED, EXTRA))?.[1];

	await page.goto(`/events/${id}`);
	const main = page.locator("main");
	const register = main.getByRole("button", { exact: true, name: "Register" });
	await expect(register).toBeVisible(SLOW);
	await quietNetwork(page, SETTLE_MS);
	await page.evaluate(() => {
		(window as unknown as { sameLoad?: boolean }).sameLoad = true;
	});

	await main.locator('a[href="/events"]').first().click();
	const onCard = main
		.getByRole("button", { exact: true, name: `Register for ${TITLE}` })
		.first();
	await expect(onCard).toBeVisible(SLOW);
	const saved = page.waitForResponse((res) =>
		new URL(res.url()).pathname.endsWith(`/api/events/${id}/rsvp`)
	);
	await onCard.click();
	expect((await saved).status()).toBe(200);
	await expect(onCard).toBeHidden();

	await page.goBack();
	await page.waitForURL((url) => url.pathname === `/events/${id}`);
	await expect(main.getByText("You're going", { exact: true })).toBeVisible();
	await expect(register).toHaveCount(0);
	expect(
		await page.evaluate(
			() => (window as unknown as { sameLoad?: boolean }).sameLoad
		)
	).toBe(true);
	await context.close();
});
