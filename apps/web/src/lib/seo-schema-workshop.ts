import type { GiveawayDetail } from "@hype/contracts/casino";
import { type CoinflipDetail, coinsText } from "@hype/contracts/coinflip";
import { plainPlayerName, plainText } from "@hype/contracts/colour-codes";
import { itemTypeName } from "@hype/contracts/item-type-names";
import type { MapDetail } from "@hype/contracts/maps";
import { fullCents } from "@hype/contracts/number-format";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import type { TradePost, TradePostWant } from "@hype/contracts/trade-posts";
import type {
	Author,
	ReviewResult,
	WorkshopDetail,
} from "@hype/contracts/workshop";
import type { CollectionDetail } from "@hype/contracts/workshop-social";

import { fitTitle } from "@/lib/fit-title";
import { absoluteUrl } from "@/lib/seo";
import {
	compact,
	type InteractionCounts,
	interactionCounters,
	type PersonRef,
	personNode,
	type SchemaNode,
} from "@/lib/seo-schema";
import { count, monthYear, plural } from "@/lib/seo-schema-social";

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

/** "Control Points map"; just "Map" when its mode is not known. */
export const mapKind = (map: MapDetail, modeLabel: string) =>
	map.mode === "other" ? "Map" : `${modeLabel} map`;

/**
 * "Badlands (cp_badlands) · Control Points map"; without its kind when that
 * makes it too long, as the file's name says it too ("slender_the_abyss").
 */
export function mapTitle(map: MapDetail, modeLabel: string): string {
	const name =
		map.name === map.title ? map.title : `${map.title} (${map.name})`;
	return fitTitle(`${name} · ${mapKind(map, modeLabel)}`, name);
}

/** Where a map with no play and no rating stands: the facts it does have. */
function untriedMap(map: MapDetail): string {
	const added = monthYear(map.addedAt);
	return sentences(
		added ? `Added ${added}.` : null,
		map.rotationServers > 0
			? `In the rotation of ${plural(map.rotationServers, "server")}.`
			: null
	);
}

/** The map's description: what it is, its play and rating, then staff's text. */
export function mapDescription(map: MapDetail, modeLabel: string): string {
	const creators = joinNames(map.creators.map((creator) => creator.name));
	const kind = map.mode === "other" ? "a map" : `${article(modeLabel)} map`;
	const played = hours(map.allTime.secondsPlayed);
	return sentences(
		`${map.title} (${map.name}) is ${kind}${creators ? ` by ${creators}` : ""} on the titan.tf TF2 servers.`,
		played > 0
			? `${plural(played, "hour")} played by ${plural(map.allTime.uniquePlayers, "player")}.`
			: null,
		map.rating.count > 0
			? `Rated ${map.rating.average.toFixed(1)} of 5 by ${plural(map.rating.count, "player")}.`
			: null,
		played === 0 && map.rating.count === 0 ? untriedMap(map) : null,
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

/** The maker's name as readers see it; "" when the account is gone. */
export const makerName = (author: Pick<Author, "name" | "steamId">) =>
	author.steamId ? plainPlayerName(author.name) : "";

/** What was made: "Medic Call", "Melee weapon", "Map". */
export function submissionKind({ submission }: WorkshopDetail): string {
	switch (submission.type) {
		case "Item":
			return submission.itemType ? itemTypeName(submission.itemType) : "Item";
		case "Weapon":
			return submission.weaponSlot
				? `${submission.weaponSlot} weapon`
				: "Weapon";
		case "Other":
			return "Submission";
		default:
			return submission.type;
	}
}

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
export function missionFacts({
	mission,
}: Pick<WorkshopDetail, "mission">): string | null {
	return mission
		? `${plural(mission.waveList.length, "wave")} on ${mission.map}, ${MISSION_TIER_LABELS[mission.tier]} difficulty${mission.needsRafmod ? ", needs rafmod" : ""}.`
		: null;
}

/** "Dustbowl: Map by Heavy in the titan.tf workshop, accepted.", its votes, a mission's facts, then the text. */
export function workshopDescription(
	detail: WorkshopDetail,
	text: string
): string {
	const { favouriteCount, mission, rating, submission, upvotes } = detail;
	const maker = makerName(submission.author);
	const share = rating.enough ? ` (${rating.percentage}% up)` : "";
	const numbers = [
		upvotes > 0 ? `${plural(upvotes, "upvote")}${share}` : "",
		favouriteCount > 0 ? plural(favouriteCount, "favourite") : "",
	].filter(Boolean);
	const title = plainText(submission.title);
	const kind = submissionKind(detail);
	// Some titles name their own kind: "Name Tag: Bonk".
	const named = title.toLowerCase().startsWith(`${kind.toLowerCase()}:`);
	const lead = named ? title : `${title}: ${kind}`;
	return sentences(
		`${lead}${maker ? ` by ${maker}` : ""} in the titan.tf workshop, ${RESULT_LABEL[submission.result] ?? "waiting for review"}.`,
		numbers.length > 0 ? `${numbers.join(", ")}.` : null,
		missionFacts({ mission }),
		text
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
		name: plainText(submission.title),
		path: `/workshop/${submission.id}`,
	});
}

/** "Hats: workshop collection by Heavy with 12 submissions and 4 favourites." */
export function collectionDescription(
	detail: CollectionDetail,
	text: string
): string {
	const { author, favouriteCount, title } = detail.collection;
	const items = visibleItems(detail);
	const maker = makerName(author);
	const names = items.map((item) => plainText(item.title));
	return sentences(
		`${plainText(title)}: workshop collection${maker ? ` by ${maker}` : ""} with ${plural(items.length, "submission")}${favouriteCount > 0 ? ` and ${plural(favouriteCount, "favourite")}` : ""}.`,
		text || (names.length > 0 ? `Holds ${someNames(names)}.` : null)
	);
}

/** Submissions a visitor sees in the collection. */
export const visibleItems = ({ items }: CollectionDetail) =>
	items.flatMap((item) =>
		item.submission && !item.hidden ? [item.submission] : []
	);

/** Unlisted (link only) or nothing a visitor can see in it. */
export const isHiddenCollection = (detail: CollectionDetail) =>
	detail.collection.visibility === "unlisted" ||
	visibleItems(detail).length === 0;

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
				name: plainText(item.title),
				position: index + 1,
				url: absoluteUrl(`/workshop/${item.id}`),
			})),
			numberOfItems: items.length,
		},
		name: plainText(collection.title),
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
		entry.item && !(entry.gone || entry.stopped)
			? [plainText(entry.item.name)]
			: []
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

/** "Coinflip #12 on titan.tf: Heavy against Scout for 50 Lucky Coins, won by Heavy." An old game names its items. */
export function coinflipDescription(cf: CoinflipDetail): string {
	const host = cf.host?.name ?? "A player";
	const against = cf.participant
		? ` against ${cf.participant.name}`
		: ", waiting for a second player";
	const items = cf.hostItems.length + cf.participantItems.length;
	const pot =
		cf.coins > 0
			? coinsText(cf.coins * (cf.participant ? 2 : 1))
			: `${credits(cf.total)} in ${plural(items, "item")}`;
	return sentences(
		`Coinflip #${cf.number} on titan.tf: ${host}${against} for ${pot}${cf.ended && cf.winner ? `, won by ${cf.winner.name}` : ""}.`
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
