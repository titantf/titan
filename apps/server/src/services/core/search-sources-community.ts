// What the site search finds by name among what players and staff make:
// guilds, events, workshop, player contracts, votes, giveaways, the market
// and trade posts (./search-names.ts). Help is in the docs, which the web app
// searches itself (apps/web/src/lib/docs/found.ts).
import { isMinor } from "@hype/contracts/age";
import { plainText } from "@hype/contracts/colour-codes";
import { itemImageUrl } from "@hype/contracts/items";
import { MATCH, matchScore } from "@hype/contracts/search-rank";
import {
	CalendarPostModel,
	EventModel,
	GiveawayModel,
	GuildModel,
	PlayerContractModel,
	UserModel,
	VoteModel,
	WorkshopCollectionModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { browseIndex } from "../market/browse-index";
import { listBoard } from "../market/trade-post-list";
import {
	hasSummary,
	plainCredits,
	wantsSummary,
} from "../market/trade-post-text";
import { voteText } from "../workshop/vote-rules";
import { registerSearchProvider, type SearchResult } from "./search";
import {
	dayOf,
	type NamedRow,
	registerNameSource,
	scoreLess,
} from "./search-names";

const NOT_DELETED = { deleted: { $in: [false, null] } };

const plural = (count: number, word: string) =>
	`${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

async function guilds(): Promise<NamedRow[]> {
	const rows = await GuildModel.find()
		.select({ memberCount: 1, name: 1, tag: 1 })
		.sort({ score: -1 })
		.lean();
	return rows.map((guild) => ({
		description: `[${guild.tag}] · ${plural(guild.memberCount ?? 0, "member")}`,
		href: `/guilds/${encodeURIComponent(guild.tag)}`,
		id: String(guild._id),
		keywords: [guild.tag],
		name: plainText(guild.name),
	}));
}

/** Events, the newest first, and the calendar's own posts. */
async function events(): Promise<NamedRow[]> {
	const [hosted, posts] = await Promise.all([
		EventModel.find({
			...NOT_DELETED,
			parentId: null,
			pending: { $in: [false, null] },
		})
			.select({ banner: 1, startAt: 1, title: 1 })
			.sort({ startAt: -1 })
			.lean(),
		CalendarPostModel.find({ visible: true })
			.select({ banner: 1, publishedAt: 1, title: 1 })
			.sort({ publishedAt: -1 })
			.lean(),
	]);
	return [
		...hosted.map((event) => ({
			description: dayOf(event.startAt),
			href: `/events/${String(event._id)}`,
			id: String(event._id),
			image: event.banner,
			name: plainText(event.title),
		})),
		...posts.map((post) => ({
			description: dayOf(post.publishedAt),
			href: `/calendar/${String(post._id)}`,
			id: String(post._id),
			image: post.banner,
			name: plainText(post.title),
		})),
	];
}

/** Submissions, the public collections of them, and contracts players wrote. */
async function workshop(): Promise<NamedRow[]> {
	const [submissions, collections, contracts] = await Promise.all([
		WorkshopSubmissionModel.find(NOT_DELETED)
			.select({ thumbnail: 1, title: 1, type: 1 })
			.sort({ views: -1 })
			.lean(),
		WorkshopCollectionModel.find({ ...NOT_DELETED, visibility: "public" })
			.select({ cover: 1, title: 1 })
			.lean(),
		PlayerContractModel.find({ status: { $in: ["live", "ended"] } })
			.select({ name: 1 })
			.sort({ publishedAt: -1 })
			.lean(),
	]);
	return [
		...submissions.map((row) => ({
			description: row.type,
			href: `/workshop/${String(row._id)}`,
			id: String(row._id),
			image: row.thumbnail,
			name: plainText(row.title),
		})),
		...collections.map((row) => ({
			description: "Collection",
			href: `/workshop/collections/${String(row._id)}`,
			id: String(row._id),
			image: row.cover,
			name: plainText(row.title),
		})),
		...contracts.map((row) => ({
			description: "Player contract",
			href: `/workshop/contracts/${String(row._id)}`,
			id: String(row._id),
			name: plainText(row.name),
		})),
	];
}

registerNameSource({
	cost: 8,
	key: "guilds",
	load: guilds,
	order: 25,
	title: "Guilds",
});
registerNameSource({
	cost: 6,
	key: "events",
	load: events,
	order: 38,
	title: "Events",
});
registerNameSource({
	cost: 9,
	key: "workshop",
	load: workshop,
	order: 56,
	title: "Workshop",
});
registerNameSource({
	cost: 9,
	key: "votes",
	load: async () =>
		(
			await VoteModel.find(NOT_DELETED)
				.select({ banner: 1, createdAt: 1, legacyId: 1, title: 1 })
				.sort({ createdAt: -1 })
				.lean()
		).map((vote) => ({
			description: dayOf(vote.createdAt),
			href: `/forum/votes/${String(vote._id)}`,
			id: String(vote._id),
			image: vote.banner,
			name: plainText(voteText(vote, vote.title)),
		})),
	order: 58,
	title: "Votes",
});
registerNameSource({
	cost: 9,
	key: "giveaways",
	load: async () =>
		(
			await GiveawayModel.find({
				endsAt: { $gt: new Date() },
				status: "active",
			})
				.select({ number: 1, title: 1 })
				.sort({ endsAt: 1 })
				.lean()
		).map((giveaway) => ({
			href: `/arcade/giveaways/${giveaway.number}`,
			id: String(giveaway.number),
			name: plainText(giveaway.title),
		})),
	order: 60,
	title: "Giveaways",
	ttlMs: 60_000,
	// The Arcade is not shown to a player who says they are under 18.
	visible: async (viewerId) =>
		!(
			viewerId &&
			isMinor(
				(await UserModel.findById(viewerId).select({ ageBracket: 1 }).lean())
					?.ageBracket
			)
		),
});
registerNameSource({
	cost: 8,
	key: "market",
	load: async () =>
		(await browseIndex()).map(({ count, item, minPrice }) => ({
			description: `${count.toLocaleString("en-US")} listed${
				minPrice === null ? "" : ` from ${plainCredits(minPrice)}`
			}`,
			href: `/market/${item.id}`,
			id: item.id,
			image: itemImageUrl(item.image),
			item: { quality: item.quality, type: item.type },
			keywords: [`${item.quality} ${item.name}`],
			name: item.name,
		})),
	order: 31,
	title: "Market",
	ttlMs: 60_000,
});

const TRADE_COST = 12;

/** Open trade posts that give or ask for an item of that name. */
async function tradePosts(
	q: string,
	limit: number,
	viewerId: string | null
): Promise<SearchResult[]> {
	const { items } = await listBoard({ limit, q, sort: "bumped" }, viewerId);
	return items.map(({ code, has, id, user, wants }) => {
		const given = has.items.flatMap(({ item }) => (item ? [item.name] : []));
		const asked = wants.map(({ amount, item, kind }) => ({
			amount,
			kind,
			name: item?.name ?? null,
		}));
		const named = [...given, ...asked.flatMap(({ name }) => name ?? [])];
		return {
			description: user.name,
			href: `/market/posts/${code}`,
			id,
			score: scoreLess(
				Math.max(MATCH.text, ...named.map((name) => matchScore(q, name))),
				TRADE_COST
			),
			title: `${hasSummary(given, has.credits, has.gems)} for ${wantsSummary(asked)}`,
		};
	});
}

registerSearchProvider({
	key: "trades",
	limit: 5,
	order: 33,
	search: tradePosts,
	title: "Trade posts",
});
