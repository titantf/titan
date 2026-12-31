/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Every public detail page (a page with a `[param]` in its path) has a share
 * card and a title and description of its own (#435). A new one fails here
 * until it has opengraph-image.tsx, twitter-image.tsx and generateMetadata,
 * or a line in NO_CARD that says why nobody can share it.
 */
const SITE = join(import.meta.dir, "../../app/(site)");

const EDITOR = "an editor, for its author or staff";
const REDIRECT = "sends the reader on to another page";
const OWN = "only its owner and staff can open it";

const NO_CARD: Readonly<Record<string, string>> = {
	"(chat)/messages/[steamId]": OWN,
	"(chat)/messages/group/[id]": OWN,
	"activity/[id]/insights": OWN,
	"apply/candidates/[id]":
		"a candidacy closes within weeks: Staff applications' own card",
	"blog/[id]/edit": EDITOR,
	"blog/drafts/[id]": EDITOR,
	"calendar/[id]/edit": EDITOR,
	"collection/[user]": REDIRECT,
	"collection/[user]/checklist": REDIRECT,
	"collection/[user]/pets": REDIRECT,
	"docs/[...slug]": "drawn by the /docs-card route",
	"events/[id]/edit": EDITOR,
	"factions/[tag]": REDIRECT,
	"feed/[tab]": "the feed's own section card",
	"forum/thread/[id]/edit": EDITOR,
	"forum/votes/[id]/edit": EDITOR,
	"guilds/[tag]/manage": "for the guild's members",
	"inventory/[user]": REDIRECT,
	"leaderboards/arcade/[game]": "the leaderboards' own section card",
	"market/auctions/[id]": "an auction ends within days: the Market's own card",
	"market/posts/[id]/edit": EDITOR,
	"outpost/[id]": "a trade closes within days: the Outpost's own card",
	"party/[code]": "a party ends within hours: Play's own card",
	"patches/[number]": REDIRECT,
	"pets/stadiums/[map]": "its holder changes within hours: Pets' own card",
	"profiles/[key]": REDIRECT,
	"servers/sponsored/invoices/[number]": OWN,
	"servers/sponsored/invoices/[number]/print": OWN,
	"servers/sponsored/manage/[id]": "for its owner and their co-admins",
	"servers/sponsored/servers/[number]": OWN,
	"support/topics/[number]":
		"its owner can take it back, and a sent card would stay",
	"tickets/[number]": OWN,
	"trading/live/[id]": "only its two players can open it",
	"u/[steamId]/staff": "for staff and the player themselves",
	"workshop/[id]/edit": EDITOR,
	"workshop/balance/[id]/edit": EDITOR,
	"workshop/balance/new/[[...pick]]": "a form, for signed-in players",
	"workshop/collections/[id]/edit": EDITOR,
};

const CARD_FILES = ["opengraph-image.tsx", "twitter-image.tsx"];
const PAGE = /[\\/]page\.tsx$/;

const detailPages = readdirSync(SITE, { recursive: true })
	.map(String)
	.filter((file) => PAGE.test(file) && file.includes("["))
	.map((file) => file.replace(PAGE, "").replaceAll("\\", "/"))
	// The same page in a dialog: a shared link opens the page itself.
	.filter((page) => !page.startsWith("@modal/"))
	.sort();

const hasCard = (page: string) =>
	CARD_FILES.every((file) => existsSync(join(SITE, page, file)));

const read = (page: string) =>
	readFileSync(join(SITE, page, "page.tsx"), "utf8");

/** `pageMetadata` sends the section's card unless the page says `image: null`. */
const sendsSectionCard = (page: string) => {
	const text = read(page);
	return text.includes("pageMetadata(") && !text.includes("image: null");
};

const hasOwnText = (page: string) => read(page).includes("generateMetadata");

describe("share cards of the detail pages", () => {
	test("every public detail page has a card and text of its own", () => {
		const missing = detailPages.filter(
			(page) => !(page in NO_CARD || (hasCard(page) && hasOwnText(page)))
		);
		expect(missing).toEqual([]);
	});

	test("a page with a card of its own does not send its section's", () => {
		expect(detailPages.filter(hasCard).filter(sendsSectionCard)).toEqual([]);
	});

	test("the list names real pages that have no card", () => {
		const listed = Object.keys(NO_CARD);
		expect(listed.filter((page) => !detailPages.includes(page))).toEqual([]);
		expect(listed.filter(hasCard)).toEqual([]);
	});
});
