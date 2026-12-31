import { plainPlayerName } from "@hype/contracts/colour-codes";
import { htmlToPlainText } from "@hype/contracts/html-text";
import { siteFlairOfImage } from "@hype/contracts/site-items";
import { ORGANIZATION_ID } from "@/components/seo/json-ld";
import { itemImageUrl } from "@/lib/items";
import { siteLookStill } from "@/lib/og/site-look-still";
import { absoluteUrl, SITE_NAME } from "@/lib/seo";

/**
 * schema.org node builders for the detail pages (profiles, forum threads,
 * items, events, articles). Each takes the real fields a page already read
 * and leaves out what it does not have: no empty strings, no zero counts
 * made up for a field the API did not send. Pages render the nodes with
 * `<JsonLd data={[node, breadcrumbList(...)]} />`.
 */

/** One schema.org node. */
export type SchemaNode = Record<string, unknown>;

/** Interactions schema.org counts on a person, a post or a comment. */
export type Interaction =
	| "CommentAction"
	| "FollowAction"
	| "LikeAction"
	| "ViewAction"
	| "WriteAction";

/** Counts per interaction; a missing or negative count is left out. */
export type InteractionCounts = Partial<
	Record<Interaction, number | null | undefined>
>;

const isEmpty = (value: unknown) =>
	value === undefined ||
	value === null ||
	value === "" ||
	(Array.isArray(value) && value.length === 0);

/** The node without its empty fields (undefined, null, "", []). */
export function compact(node: SchemaNode): SchemaNode {
	return Object.fromEntries(
		Object.entries(node).filter(([, value]) => !isEmpty(value))
	);
}

/** An InteractionCounter for one kind of interaction. */
export function interactionCounter(
	type: Interaction,
	count: number
): SchemaNode {
	return {
		"@type": "InteractionCounter",
		interactionType: `https://schema.org/${type}`,
		userInteractionCount: count,
	};
}

/** Counters for the counts that are real (finite and not negative). */
export function interactionCounters(counts: InteractionCounts): SchemaNode[] {
	const out: SchemaNode[] = [];
	for (const [type, count] of Object.entries(counts)) {
		if (typeof count === "number" && Number.isFinite(count) && count >= 0) {
			out.push(interactionCounter(type as Interaction, count));
		}
	}
	return out;
}

/**
 * Plain text of rendered HTML (a post or comment body): tags out, entities
 * decoded, spoilers masked (lib/html-text).
 */
export const htmlText = htmlToPlainText;

const SPACE = /\s+/g;

/** A player's public profile path. */
export const profilePath = (steamId: string) => `/u/${steamId}`;

/** A player as the API sends them on posts, comments and owners. */
export interface PersonRef {
	avatar?: string | null;
	name: string;
	steamId?: string | null;
}

/** A Person node linking to the player's profile, by their plain name. */
export function personNode(person: PersonRef): SchemaNode {
	return compact({
		"@type": "Person",
		image: person.avatar ? absoluteUrl(person.avatar) : undefined,
		name: plainPlayerName(person.name) || person.name,
		url: person.steamId ? absoluteUrl(profilePath(person.steamId)) : undefined,
	});
}

/** The site's Organization by reference (publisher, organizer, brand). */
export const organizationRef = (): SchemaNode => ({
	"@id": ORGANIZATION_ID,
	"@type": "Organization",
	name: SITE_NAME,
});

export interface ProfileInput extends PersonRef {
	/** When the player first joined, when known. */
	joinedAt?: string | null;
	/** Followers (FollowAction), posts written (WriteAction), likes received. */
	received?: InteractionCounts;
	steamId: string;
	/** The player's own bio, as plain text. */
	text?: string | null;
	written?: InteractionCounts;
}

/** A ProfilePage whose mainEntity is the player (Google profile-page markup). */
export function profilePageNode(profile: ProfileInput): SchemaNode {
	const url = absoluteUrl(profilePath(profile.steamId));
	return compact({
		"@type": "ProfilePage",
		dateCreated: profile.joinedAt ?? undefined,
		mainEntity: compact({
			"@type": "Person",
			agentInteractionStatistic: interactionCounters(profile.written ?? {}),
			description: profile.text ?? undefined,
			identifier: profile.steamId,
			image: profile.avatar ? absoluteUrl(profile.avatar) : undefined,
			interactionStatistic: interactionCounters(profile.received ?? {}),
			name: profile.name,
			url,
		}),
		url,
	});
}

export interface CommentInput {
	author: PersonRef;
	datePublished: string;
	likes?: number | null;
	replies?: CommentInput[];
	/** Plain text of the comment. */
	text: string;
	/** Link to the comment, when it has its own anchor. */
	url?: string;
}

/** A Comment node (and its replies), skipping comments with no text. */
export function commentNode(comment: CommentInput): SchemaNode {
	return compact({
		"@type": "Comment",
		author: personNode(comment.author),
		comment: (comment.replies ?? [])
			.filter((reply) => reply.text)
			.map(commentNode),
		datePublished: comment.datePublished,
		interactionStatistic: interactionCounters({ LikeAction: comment.likes }),
		text: comment.text,
		url: comment.url ? absoluteUrl(comment.url) : undefined,
	});
}

export interface PostingInput {
	author: PersonRef;
	/** All comments of the thread, not only the first page. */
	commentCount?: number | null;
	/** Top-level comments shown on the first page (with their replies). */
	comments?: CommentInput[];
	dateModified?: string | null;
	datePublished: string;
	headline: string;
	image?: string | null;
	likeCount?: number | null;
	path: string;
	/** The forum section it is in. */
	section?: string | null;
	/** Plain text of the opening post. */
	text: string;
	viewCount?: number | null;
}

/** Google caps a headline at 110 characters. */
const HEADLINE_MAX = 110;

/** A headline Google accepts: at most 110 characters, cut on a word. */
export function headline(text: string): string {
	const flat = text.replace(SPACE, " ").trim();
	if (flat.length <= HEADLINE_MAX) {
		return flat;
	}
	const cut = flat.slice(0, HEADLINE_MAX - 1);
	const space = cut.lastIndexOf(" ");
	return `${space > 60 ? cut.slice(0, space) : cut}…`;
}

/** A DiscussionForumPosting (Google discussion-forum markup). */
export function forumPostingNode(post: PostingInput): SchemaNode {
	const url = absoluteUrl(post.path);
	return compact({
		"@type": "DiscussionForumPosting",
		articleSection: post.section ?? undefined,
		author: personNode(post.author),
		comment: (post.comments ?? []).filter((c) => c.text).map(commentNode),
		dateModified: post.dateModified ?? undefined,
		datePublished: post.datePublished,
		headline: headline(post.headline),
		image: post.image ? absoluteUrl(post.image) : undefined,
		interactionStatistic: interactionCounters({
			CommentAction: post.commentCount,
			LikeAction: post.likeCount,
			ViewAction: post.viewCount,
		}),
		mainEntityOfPage: url,
		text: post.text,
		url,
	});
}

/** A price in a real currency (ISO 4217). Site credits and gems are not one. */
export interface OfferInput {
	availability?: "InStock" | "OutOfStock" | "SoldOut";
	price: number;
	priceCurrency: string;
}

const CURRENCY = /^[A-Z]{3}$/;
const WHITESPACE = /\s+/g;

export interface ProductInput {
	/** Category in the catalogue ("Hat", "Key"). */
	category?: string | null;
	description?: string | null;
	image?: string | null;
	name: string;
	/** Only a real listed price in a real currency; otherwise no offers. */
	offer?: OfferInput | null;
	path: string;
	/** Item serial or catalogue id. */
	sku?: string | null;
}

/**
 * The picture of a Product. The catalogue keeps the plain path
 * ("images/items/..."), served under /assets. A site look's is a name and not
 * a file: the still it is made of, or none.
 */
function productImage(image: string | null | undefined): string | undefined {
	if (!image) {
		return;
	}
	const path = siteFlairOfImage(image)
		? siteLookStill(image)?.src
		: itemImageUrl(image);
	return path ? absoluteUrl(path) : undefined;
}

/**
 * A Product. Offers only for a price in an ISO 4217 currency: an item priced
 * in site credits stays valid schema without them (not rich-result eligible).
 */
export function productNode(product: ProductInput): SchemaNode {
	const url = absoluteUrl(product.path);
	const offer =
		product.offer &&
		CURRENCY.test(product.offer.priceCurrency) &&
		product.offer.price > 0
			? {
					"@type": "Offer",
					availability: `https://schema.org/${product.offer.availability ?? "InStock"}`,
					price: product.offer.price.toFixed(2),
					priceCurrency: product.offer.priceCurrency,
					url,
				}
			: undefined;
	return compact({
		"@type": "Product",
		brand: { "@type": "Brand", name: SITE_NAME },
		category: product.category ?? undefined,
		// One line: a multi-line item description reads as sentences (#1257).
		description:
			product.description?.replace(WHITESPACE, " ").trim() || undefined,
		image: productImage(product.image),
		name: product.name,
		offers: offer,
		sku: product.sku ?? undefined,
		url,
	});
}

export interface EventInput {
	description?: string | null;
	endDate?: string | null;
	image?: string | null;
	name: string;
	path: string;
	startDate: string;
}

/** An online Event (played on the site's game servers), Google event markup. */
export function eventNode(event: EventInput): SchemaNode {
	const url = absoluteUrl(event.path);
	return compact({
		"@type": "Event",
		description: event.description ?? undefined,
		endDate: event.endDate ?? undefined,
		eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
		eventStatus: "https://schema.org/EventScheduled",
		image: event.image ? absoluteUrl(event.image) : undefined,
		location: { "@type": "VirtualLocation", url },
		name: event.name,
		organizer: organizationRef(),
		startDate: event.startDate,
		url,
	});
}

export type ArticleType =
	| "Article"
	| "BlogPosting"
	| "NewsArticle"
	| "TechArticle";

export interface ArticleInput {
	/** The writer; the site itself when unknown. */
	author?: PersonRef | null;
	dateModified?: string | null;
	datePublished?: string | null;
	description?: string | null;
	headline: string;
	image?: string | null;
	path: string;
	type?: ArticleType;
	wordCount?: number | null;
}

/** An Article / BlogPosting / NewsArticle / TechArticle (Google article markup). */
export function articleNode(article: ArticleInput): SchemaNode {
	const url = absoluteUrl(article.path);
	return compact({
		"@type": article.type ?? "Article",
		author: article.author ? personNode(article.author) : organizationRef(),
		dateModified: article.dateModified ?? undefined,
		datePublished: article.datePublished ?? undefined,
		description: article.description ?? undefined,
		headline: headline(article.headline),
		image: article.image ? absoluteUrl(article.image) : undefined,
		mainEntityOfPage: url,
		publisher: organizationRef(),
		url,
		wordCount: article.wordCount ?? undefined,
	});
}

export interface GameServerInput {
	name: string;
	online: boolean;
	path: string;
	/** Players on it right now, when the server reports it. */
	playersOnline?: number | null;
}

/** A GameServer node for a Team Fortress 2 server the site runs. */
export function gameServerNode(server: GameServerInput): SchemaNode {
	return compact({
		"@type": "GameServer",
		game: { "@type": "VideoGame", name: "Team Fortress 2" },
		name: server.name,
		playersOnline: server.playersOnline ?? undefined,
		serverStatus: `https://schema.org/${server.online ? "OnlineServerStatus" : "OfflineServerStatus"}`,
		url: absoluteUrl(server.path),
	});
}
