// What the server did already, and the page did not hear, on a desktop and a
// phone, with pictures: an application opens its first ticket (#5333), one's
// own weapon suggestion is not "somebody's" (#5334), and a held reply goes
// once it is handled (#5335). Made-up players only.
import { cardDesignerApplicationsOpen } from "@hype/contracts/card-designers";
import { expect, type Page, test } from "@playwright/test";

import { type Api, clearRewards, runId } from "../flows/helpers";
import { quietNetwork } from "../quiet-network";
import { signIn } from "../two-step/kit";
import { centre, pressAbove } from "./forum-kit";
import { pressToOpen, type Screen, SLOW, type Width, write } from "./kit";
import {
	countMine,
	loseNextAnswer,
	shootAt,
	UNKNOWN,
	walk,
} from "./lost-answer";
import { otherPlayer } from "./other-player";

/** One player per width: a position takes one open application. */
const PLAYERS: Record<Width, string> = { desktop: "u37", phone: "u38" };
/** Two weapons of the Mann Assault ban list, one suggestion each. */
const WEAPONS: Record<Width, string> = { desktop: "35", phone: "36" };
const FORM_PAGE = "/apply/card-designer";
const APPLY = "/api/support/applications/card-designer";
const TICKETS = "/api/support/tickets";
const TICKET_PAGE = /\/tickets\/\d+$/;
const SUGGESTIONS = "/api/balance/ma-bans/suggestions";
const POSTS = "/api/social/posts";

// Both widths write as the same author in the last test.
test.describe.configure({ mode: "default" });

async function become({ api, context }: Screen, width: Width) {
	await signIn(context, PLAYERS[width]);
	await clearRewards(api);
}

const unknown = (page: Page) => page.getByText(UNKNOWN).first();

walk(
	"an application sent again opens the first one",
	"user",
	async (screen, width) => {
		test.skip(
			!cardDesignerApplicationsOpen(new Date()),
			"card designer applications are closed"
		);
		const { api, page } = screen;
		await become(screen, width);
		const concept = `The King of Spades as a Heavy ${runId()}`;
		await page.goto(FORM_PAGE);
		await expect(page.locator("#app-nickname")).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await page.locator("#app-nickname").fill("Scout Painter");
		await page.locator("#app-portfolio").fill("https://example.com/art");
		await page.locator("#app-concept").fill(concept);
		const terms = page.locator("form").getByRole("checkbox");
		await centre(terms);
		await screen.press(terms);
		await expect(terms).toBeChecked();
		await loseNextAnswer(page, APPLY);
		// The page's own refresh would show the application already. On the bad
		// connection that lost the answer it comes late.
		await page.route(
			(url) => url.pathname === FORM_PAGE && url.searchParams.has("_rsc"),
			async (route) => {
				await new Promise((done) => setTimeout(done, 12_000));
				await route.fallback().catch(() => undefined);
			}
		);
		await pressAbove(screen, "Submit application");
		await expect(unknown(page)).toBeVisible(SLOW);

		await pressAbove(screen, "Submit application");
		await page.waitForURL(TICKET_PAGE, SLOW);
		const words = page.locator("main").getByText(concept).first();
		await expect(words).toBeVisible(SLOW);
		await shootAt(screen, words, "5333-first-application");
		const mine = await api.get<{ items: unknown[] }>(TICKETS);
		expect(mine.body.items).toHaveLength(1);

		// A player who refreshes instead finds it below the positions.
		await page.goto(FORM_PAGE);
		const row = page.locator('main a[href*="/tickets/"]').first();
		await expect(row).toBeVisible(SLOW);
		await shootAt(screen, row, "5333-my-applications");
	}
);

walk(
	"a suggestion with a lost answer is one's own",
	"user",
	async (screen, width) => {
		const { page } = screen;
		await become(screen, width);
		await page.goto(`/workshop/balance/new/ma-bans/${WEAPONS[width]}`);
		const reason = page.locator("#balance-reason");
		await expect(reason).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await reason.fill(`It fits these waves better ${runId()}`);
		await loseNextAnswer(page, SUGGESTIONS);
		await pressAbove(screen, "Open it to votes");
		const own = page.getByText("You suggested this change already.");
		await expect(own).toBeVisible(SLOW);
		await expect(
			page.getByText("Somebody suggested this change already.")
		).toHaveCount(0);
		await shootAt(screen, own, "5334-your-own");
		const open = page.getByRole("link", { name: "Open your suggestion" });
		await screen.press(open);
		await expect(page).not.toHaveURL(/\/new\//, SLOW);
	}
);

/** A post whose replies wait, and two replies of somebody else. */
async function heldReplies(api: Api, writer: Api, run: string) {
	const { post } = await write<{ post: { id: string } }>(api, "POST", POSTS, {
		approveReplies: true,
		content: `Which wave is the hardest ${run}`,
	});
	const reply = async (content: string) =>
		(
			await write<{ comment: { id: string } }>(
				writer,
				"POST",
				`${POSTS}/${post.id}/comments`,
				{ content }
			)
		).comment.id;
	return {
		first: await reply(`The last one ${run}`),
		post: post.id,
		second: await reply(`The tank wave ${run}`),
	};
}

walk(
	"a held reply leaves the page once it is handled",
	"user",
	async (screen, width) => {
		const { api, page } = screen;
		const writer = await otherPlayer(screen, "user2");
		const run = `${runId()} ${width}`;
		const { first, post, second } = await heldReplies(api, writer.api, run);
		const held = (id: string) => page.locator(`[data-comment-id="${id}"]`);
		await page.goto(`/activity/${post}`);
		await expect(held(first)).toBeVisible(SLOW);
		await expect(held(second)).toBeVisible(SLOW);
		await quietNetwork(page, 6000);

		// Approved, and the answer is lost: once more lets the same reply in.
		const approve = held(first).getByRole("button", { name: "Approve" });
		await loseNextAnswer(page, `/api/social/pending-replies/${first}/approve`);
		await centre(held(first));
		await pressToOpen(screen, approve, unknown(page));
		await screen.press(approve);
		await expect(page.getByText("Reply approved").first()).toBeVisible(SLOW);
		await expect(held(first)).toHaveCount(0, SLOW);
		await expect(
			page.locator("main").getByText(`The last one ${run}`)
		).toHaveCount(1, SLOW);
		expect(
			await countMine(api, `${POSTS}/${post}/comments`, `The last one ${run}`)
		).toBe(1);

		// Its writer took the other one back: the row goes, with the reason.
		await write(writer.api, "DELETE", `/api/social/pending-replies/${second}`);
		await centre(held(second));
		await screen.press(held(second).getByRole("button", { name: "Decline" }));
		await expect(
			page.getByText("This reply was already handled").first()
		).toBeVisible(SLOW);
		await expect(held(second)).toHaveCount(0, SLOW);
		await screen.shoot("5335-handled");
	}
);
