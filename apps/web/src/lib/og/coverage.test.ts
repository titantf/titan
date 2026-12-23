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
	"@modal/(.)activity/[id]": "the post dialog over /activity/[id]",
	"activity/[id]/insights": OWN,
	"apply/candidates/[id]": "staff only",
	"blog/[id]/edit": EDITOR,
	"calendar/[id]/edit": EDITOR,
	"docs/[...slug]": "drawn by the /docs-card route",
	"events/[id]/edit": EDITOR,
	"factions/[tag]": REDIRECT,
	"forum/thread/[id]/edit": EDITOR,
	"guilds/[tag]/manage": "for the guild's members",
	"help/article/[number]/edit": EDITOR,
	"market/posts/[id]/edit": EDITOR,
	"profiles/[key]": REDIRECT,
	"servers/sponsored/invoices/[number]": OWN,
	"servers/sponsored/invoices/[number]/print": OWN,
	"servers/sponsored/servers/[number]": OWN,
	"tickets/[number]": OWN,
	"votes/[id]/edit": EDITOR,
	"workshop/[id]/edit": EDITOR,
	"workshop/collections/[id]/edit": EDITOR,
};

/** Pages still sharing a section's card (#435). Take a line out with its card. */
const WAITING: readonly string[] = [
	"activity/[id]",
	"activity/reply/[id]",
	"arcade/coinflips/[number]",
	"arcade/giveaways/[id]",
	"battlepass/[slug]",
	"bots/[slug]",
	"calendar/[id]",
	"collection/[user]",
	"forum/category/[id]",
	"forum/thread/[id]/reply/[replyId]",
	"guilds/[tag]",
	"guilds/[tag]/activity",
	"guilds/[tag]/results",
	"guilds/invite/[code]",
	"help/article/[number]",
	"help/topics/[topic]",
	"inventory/[user]",
	"items/[slug]",
	"maps/[map]",
	"market/[item]",
	"market/posts/[id]",
	"votes/[id]",
	"workshop/[id]",
	"workshop/collections/[id]",
	"workshop/contracts/[id]",
];

const CARD_FILES = ["opengraph-image.tsx", "twitter-image.tsx"];
const PAGE = /[\\/]page\.tsx$/;

const detailPages = readdirSync(SITE, { recursive: true })
	.map(String)
	.filter((file) => PAGE.test(file) && file.includes("["))
	.map((file) => file.replace(PAGE, "").replaceAll("\\", "/"))
	.sort();

const hasCard = (page: string) =>
	CARD_FILES.every((file) => existsSync(join(SITE, page, file)));

const hasOwnText = (page: string) =>
	readFileSync(join(SITE, page, "page.tsx"), "utf8").includes(
		"generateMetadata"
	);

describe("share cards of the detail pages", () => {
	test("every public detail page has a card and text of its own", () => {
		const missing = detailPages.filter(
			(page) =>
				!(
					page in NO_CARD ||
					WAITING.includes(page) ||
					(hasCard(page) && hasOwnText(page))
				)
		);
		expect(missing).toEqual([]);
	});

	test("the lists name real pages that still have no card", () => {
		const listed = [...Object.keys(NO_CARD), ...WAITING];
		expect(listed.filter((page) => !detailPages.includes(page))).toEqual([]);
		expect(WAITING.filter(hasCard)).toEqual([]);
	});
});
