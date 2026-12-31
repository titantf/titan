/**
 * The share card of a forum category and of its feeds (#435): its name, what
 * it is for, its threads and replies. Every category is public. Null for one
 * that does not exist.
 */
import type {
	ForumCategoryDto,
	ForumCategoryStats,
} from "@hype/contracts/forum";
import { markdownText } from "@hype/contracts/markdown-text";

import { FORUM_FEEDS, feedOfSlug, type NavFeed } from "@/config/forum-pages";

import type { DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { countFact } from "./social-text";
import { clampText, countOf } from "./text";
import { CARD_CACHE } from "./theme";

/** An id, or the number of an old link. */
const CATEGORY_ID = /^(?:[a-f0-9]{24}|\d{1,10})$/;
/** What the API says of a category staff wrote nothing about. */
const NO_ABOUT = "No description.";
const ALT_ABOUT = 120;

/** What a category is for, in plain words; null when staff wrote nothing. */
export const categoryAbout = ({
	description,
}: Pick<ForumCategoryDto, "description">): string | null =>
	description && description !== NO_ABOUT
		? markdownText(description) || null
		: null;

/** "Guides", or "Guides: Trending" for one of its feeds. */
export const categoryTitle = (
	{ name }: Pick<ForumCategoryDto, "name">,
	feed: NavFeed
): string =>
	feed === "overview" ? name : `${name}: ${FORUM_FEEDS[feed].label}`;

export function categoryCard(
	category: ForumCategoryStats,
	feed: NavFeed
): DetailCardModel {
	const { replies, threads } = category;
	const about = categoryAbout(category);
	// A search or a player's own list shares as the category.
	const title = categoryTitle(
		category,
		FORUM_FEEDS[feed].listed ? feed : "overview"
	);
	const size = threads ? `, ${countOf(threads, "thread")}` : "";
	const what = about ? `. ${clampText(about, ALT_ABOUT)}` : "";
	return {
		alt: `${title} on the titan.tf forum${size}${what}`,
		art: { kind: "none" },
		facts: [
			...countFact(threads, "Thread"),
			...countFact(replies, "Reply", "Replies"),
		],
		kind: "Forum",
		text: about,
		title,
	};
}

/** `slug`: the feed of /forum/category/<id>/<feed>; none is the category. */
export async function loadCategoryCard(
	id: string | undefined,
	slug?: string
): Promise<DetailCardModel | null> {
	const feed = slug === undefined ? "overview" : feedOfSlug(slug);
	if (!(id && feed && CATEGORY_ID.test(id))) {
		return null;
	}
	const category = await cardRead<ForumCategoryStats>(
		`/api/forum/categories/${id}`,
		CARD_CACHE.thread
	);
	return category ? categoryCard(category, feed) : null;
}
