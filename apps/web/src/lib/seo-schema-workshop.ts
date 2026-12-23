import type { GiveawayDetail } from "@hype/contracts/casino";
import type { CoinflipDetail } from "@hype/contracts/coinflip";
import { plainText } from "@hype/contracts/colour-codes";
import type { MapDetail } from "@hype/contracts/maps";
import { fullCents } from "@hype/contracts/number-format";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import type { TradePost, TradePostWant } from "@hype/contracts/trade-posts";
import type { ReviewResult, WorkshopDetail } from "@hype/contracts/workshop";
import type { CollectionDetail } from "@hype/contracts/workshop-social";

import { absoluteUrl } from "@/lib/seo";
import {
	compact,
	type InteractionCounts,
	interactionCounters,
	type PersonRef,
	personNode,
	type SchemaNode,
} from "@/lib/seo-schema";
import { count, plural } from "@/lib/seo-schema-social";

/**
 * Search descriptions and schema.org nodes for the maps, workshop, market
 * trade post, player job and arcade round pages. Pure functions of the API
 * answers the pages already read (tested with contract-shaped fixtures);
 * a fact the answer does not carry is left out, never made up.
 */

const SPACE = /\s+/g;
const VOWEL = /^[aeiou]/i;

/** Sentences joined with one space, empty ones skipped. */
export const sentences = (...parts: (string | null | undefined)[]) =>
	parts
		.map((part) => (part ?? "").replace(SPACE, " ").trim())
		.filter(Boolean)
		.join(" ");

/** "A", "A and B", "A, B and C" (or "A, B or C"). */
export function joinNames(names: string[], conjunction = "and"): string {
	if (names.length <= 1) {
		return names[0] ?? "";
	}
	return `${names.slice(0, -1).join(", ")} ${conjunction} ${names.at(-1)}`;
}

/** Up to `max` names, then "and N more". */
export function someNames(
	names: string[],
	max = 3,
	conjunction = "and"
): string {
	if (names.length <= max) {
		return joinNames(names, conjunction);
	}
	return `${names.slice(0, max).join(", ")} and ${count(names.length - max)} more`;
}

/** "a" or "an" before a word. */
export const article = (word: string) =>
	VOWEL.test(word) ? `an ${word}` : `a ${word}`;

/** Credits are integer cents: 1234 -> "$12.34 credits". */
export const credits = (cents: number) => `${fullCents(cents)} credits`;

/** Whole hours of play from seconds (rounded down). */
const hours = (seconds: number) => Math.floor(seconds / 3600);

/* ---------------------------------- maps ---------------------------------- */

/** The map's description: what it is, its play and rating, then staff's text. */
export function mapDescription(map: MapDetail, modeLabel: string): string {
	const creators = joinNames(map.creators.map((creator) => creator.name));
	const kind = map.mode === "other" ? "a map" : `${article(modeLabel)} map`;
	const played = hours(map.allTime.secondsPlayed);
	return sentences(
		`${map.title} (${map.name}) is ${kind}${creators ? ` by ${creators}` : ""} on the titan.tf TF2 servers.`,
		played > 0
			? `${count(played)} hours played by ${plural(map.allTime.uniquePlayers, "player")}.`
			: null,
		map.rating.count > 0
			? `Rated ${map.rating.average.toFixed(1)} of 5 by ${plural(map.rating.count, "player")}.`
			: null,
		map.description
	);
}

/** A map with no play, no rating and no text says nothing a search needs. */
export const isThinMap = (map: MapDetail) =>
	hours(map.allTime.secondsPlayed) === 0 &&
	map.rating.count === 0 &&
	!map.description?.trim();

/** The picture to share: the cover, else the newest shot. */
export const mapImage = (map: MapDetail) => map.cover ?? map.shots[0] ?? null;

export interface CreativeWorkInput {
	alternateName?: string | null;
	authors?: PersonRef[];
	dateCreated?: string | null;
	dateModified?: string | null;
	description?: string | null;
	genre?: string | null;
	images?: string[];
	interactions?: InteractionCounts;
	keywords?: string[];
	name: string;
	path: string;
	/** Mean of 1-5 star ratings and how many there are (omitted when none). */
	rating?: { average: number; count: number } | null;
}

/** A CreativeWork made for Team Fortress 2 (a map, a workshop submission). */
export function creativeWorkNode(work: CreativeWorkInput): SchemaNode {
	const url = absoluteUrl(work.path);
	const images = (work.images ?? []).filter(Boolean).map(absoluteUrl);
	const authors = (work.authors ?? []).map(personNode);
	return compact({
		"@type": "CreativeWork",
		aggregateRating:
			work.rating && work.rating.count > 0
				? {
						"@type": "AggregateRating",
						bestRating: 5,
						ratingCount: work.rating.count,
						ratingValue: Number(work.rating.average.toFixed(2)),
						worstRating: 1,
					}
				: undefined,
		alternateName: work.alternateName ?? undefined,
		author: authors.length > 1 ? authors : authors[0],
		dateCreated: work.dateCreated ?? undefined,
		dateModified: work.dateModified ?? undefined,
		description: work.description ?? undefined,
		genre: work.genre ?? undefined,
		image: images.length > 1 ? images : images[0],
		interactionStatistic: interactionCounters(work.interactions ?? {}),
		isPartOf: { "@type": "VideoGame", name: "Team Fortress 2" },
		keywords: work.keywords?.join(", "),
		name: work.name,
		url,
	});
}

/** A map's CreativeWork: creators, pictures and the players' star rating. */
export function mapNode(map: MapDetail, modeLabel: string): SchemaNode {
	return creativeWorkNode({
		alternateName: map.name === map.title ? null : map.name,
		authors: map.creators.map((creator) => ({
			name: creator.name,
			steamId: creator.steamId,
		})),
		dateCreated: map.addedAt,
		description: map.description,
		genre: modeLabel,
		images: map.shots.slice(0, 5).map((shot) => shot.url),
		name: map.title,
		path: `/maps/${encodeURIComponent(map.name)}`,
		rating: map.rating,
	});
}

/* -------------------------------- workshop -------------------------------- */

const RESULT_LABEL: Record<ReviewResult, string> = {
	accepted: "accepted",
	changes: "waiting for changes",
	closed: "closed",
	closed_mod: "closed by a moderator",
	pending: "waiting for review",
};

/** What people search a mission by; nothing for any other submission. */
function missionKeywords(
	mission: WorkshopDetail["mission"]
): string[] | undefined {
	if (!mission) {
		return;
	}
	const difficulty = `${MISSION_TIER_LABELS[mission.tier]} difficulty`;
	return ["Mann vs. Machine", mission.map, difficulty];
}

/** "7 waves on mvm_decoy, Advanced difficulty." for a mission, else null. */
function missionFacts({
	mission,
}: Pick<WorkshopDetail, "mission">): string | null {
	return mission
		? `${plural(mission.waveList.length, "wave")} on ${mission.map}, ${MISSION_TIER_LABELS[mission.tier]} difficulty${mission.needsRafmod ? ", needs rafmod" : ""}.`
		: null;
}

/** "Map by Heavy in the titan.tf workshop, accepted." then the author's text. */
export function workshopDescription(
	{ favouriteCount, mission, rating, submission, upvotes }: WorkshopDetail,
	text: string
): string {
	const kind = submission.type === "Other" ? "Submission" : submission.type;
	return sentences(
		`${kind} by ${submission.author.name} in the titan.tf workshop, ${RESULT_LABEL[submission.result] ?? "waiting for review"}.`,
		missionFacts({ mission }),
		text ||
			`${plural(upvotes, "upvote")}, ${plural(favouriteCount, "favourite")}${rating.total > 0 ? ` and ${plural(rating.total, "rating")}` : ""}.`
	);
}

/** A deleted submission (only staff still open it) or one staff closed. */
export const isHiddenSubmission = ({ submission }: WorkshopDetail) =>
	submission.deleted || submission.result === "closed_mod";

/** The submission's CreativeWork: author, dates, pictures and counts. */
export function submissionNode(
	detail: WorkshopDetail,
	text: string
): SchemaNode {
	const { mission, submission } = detail;
	return creativeWorkNode({
		authors: [submission.author],
		dateCreated: submission.createdAt,
		dateModified: submission.updatedAt,
		description: text,
		genre: submission.type,
		images: [
			submission.thumbnail,
			...detail.images.map((image) => image.url),
		].slice(0, 5),
		interactions: {
			CommentAction: detail.commentCount,
			LikeAction: detail.upvotes,
			ViewAction: submission.views,
		},
		keywords: missionKeywords(mission),
		name: submission.title,
		path: `/workshop/${submission.id}`,
	});
}

/** "Workshop collection by Heavy with 12 submissions and 4 favourites." */
export function collectionDescription(
	{ collection, items }: CollectionDetail,
	text: string
): string {
	const shown = items.filter((item) => item.submission && !item.hidden);
	return sentences(
		`Workshop collection by ${collection.author.name} with ${plural(shown.length, "submission")} and ${plural(collection.favouriteCount, "favourite")}.`,
		text
	);
}

/** Submissions a visitor sees in the collection. */
export const visibleItems = ({ items }: CollectionDetail) =>
	items.flatMap((item) =>
		item.submission && !item.hidden ? [item.submission] : []
	);

/** A CollectionPage whose mainEntity lists the submissions in order. */
export function collectionPageNode(
	detail: CollectionDetail,
	text: string
): SchemaNode {
	const { collection } = detail;
	const url = absoluteUrl(`/workshop/collections/${collection.id}`);
	const items = visibleItems(detail);
	return compact({
		"@type": "CollectionPage",
		author: personNode(collection.author),
		dateCreated: collection.createdAt,
		dateModified: collection.updatedAt,
		description: text,
		image: collection.cover ? absoluteUrl(collection.cover) : undefined,
		mainEntity: {
			"@type": "ItemList",
			itemListElement: items.map((item, index) => ({
				"@type": "ListItem",
				name: item.title,
				position: index + 1,
				url: absoluteUrl(`/workshop/${item.id}`),
			})),
			numberOfItems: items.length,
		},
		name: collection.title,
		url,
	});
}

/* ------------------------------- trade posts ------------------------------ */

function wantText(want: TradePostWant): string | null {
	switch (want.kind) {
		case "item":
			return want.item ? plainText(want.item.name) : null;
		case "credits":
			return want.amount ? credits(want.amount) : null;
		case "gems":
			return want.amount ? plural(want.amount, "gem") : null;
		default:
			return "offers";
	}
}

/** What the poster puts up: the items still in their inventory, then credits and gems. */
export function tradePostHas(post: TradePost): string[] {
	const items = post.has.items.flatMap((entry) =>
		entry.item && !entry.gone ? [plainText(entry.item.name)] : []
	);
	return [
		...items,
		...(post.has.credits > 0 ? [credits(post.has.credits)] : []),
		...(post.has.gems > 0 ? [plural(post.has.gems, "gem")] : []),
	];
}

/** "Heavy's trade: Team Captain and 2 more" (or "Trade post by Heavy"). */
export function tradePostTitle(post: TradePost): string {
	const has = tradePostHas(post);
	return has.length > 0
		? `${post.user.name}'s trade: ${someNames(has, 1)}`
		: `Trade post by ${post.user.name}`;
}

const POST_STATE: Record<TradePost["status"], string> = {
	closed: "Closed.",
	open: "",
	traded: "Traded.",
};

/** "Heavy has A, B and $5.00 credits; wants C or offers." then the notes. */
export function tradePostDescription(post: TradePost): string {
	const has = tradePostHas(post);
	const wants = post.wants.flatMap((want) => wantText(want) ?? []);
	return sentences(
		POST_STATE[post.status],
		`Trade post by ${post.user.name} on titan.tf:${has.length > 0 ? ` has ${someNames(has)};` : ""} wants ${wants.length > 0 ? someNames(wants, 3, "or") : "offers"}.`,
		post.notes
	);
}

/* --------------------------------- arcade --------------------------------- */

/** "Coinflip #12 on titan.tf: Heavy against Scout for $12.34 credits of items, won by Heavy." */
export function coinflipDescription(cf: CoinflipDetail): string {
	const host = cf.host?.name ?? "A player";
	const against = cf.participant
		? ` against ${cf.participant.name}`
		: ", waiting for a second player";
	const items = cf.hostItems.length + cf.participantItems.length;
	return sentences(
		`Coinflip #${cf.number} on titan.tf: ${host}${against} for ${credits(cf.total)} in ${plural(items, "item")}${cf.ended && cf.winner ? `, won by ${cf.winner.name}` : ""}.`
	);
}

/** "Giveaway by Heavy on titan.tf: 3 items worth $12.34 credits, 45 entries, ends 20 Dec 2026." */
export function giveawayDescription(
	giveaway: GiveawayDetail,
	day: (iso: string) => string | null,
	text: string
): string {
	const host = giveaway.host?.name ?? "A player";
	const ended = giveaway.status === "ended";
	const date = day(
		ended ? (giveaway.endedAt ?? giveaway.endsAt) : giveaway.endsAt
	);
	const when: string[] = [];
	if (date) {
		when.push(`${ended ? "ended" : "ends"} ${date}`);
	} else if (ended) {
		when.push("ended");
	}
	if (ended && giveaway.winner) {
		when.push(`won by ${giveaway.winner.name}`);
	}
	return sentences(
		`Giveaway by ${host} on titan.tf: ${[
			`${plural(giveaway.items.length, "item")} worth ${credits(giveaway.pot)}`,
			plural(giveaway.entryCount, "entry", "entries"),
			...when,
		].join(", ")}.`,
		text
	);
}
