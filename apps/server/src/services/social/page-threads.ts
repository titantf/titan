// The pages that are no post and have comments (#1636): what a page is called,
// where it is, whose it is and who may read it. The comments follow the page:
// whoever can't open it can't read them, and a closed page takes no new ones.
// Database reads only, so the access rules can import it; the comments
// themselves are in ./page-comments.
import { hasRole } from "@hype/auth";
import { baseWeapon } from "@hype/contracts/balance/base";
import type { BalanceListId } from "@hype/contracts/balance/lists";
import { loadSubtitles } from "@hype/contracts/balance/subtitles";
import type { CommentPageType } from "@hype/contracts/comment-pages";
import { LIVE_STATUSES } from "@hype/contracts/tf2-trading/posts";
import {
	BalanceSuggestionModel,
	CoinflipModel,
	EventModel,
	JackpotModel,
	LotteryModel,
	mongoose,
	PlayerContractModel,
	StoreItemModel,
	SupportTopicModel,
	Tf2TradePostModel,
	VoteModel,
	WITH_GUILD_ONLY,
	WorkshopCollectionModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { cleanItemName } from "../commerce/items";
import { assertNotTradeBanned } from "../core/trade-bans";
import { guildEventReaders } from "../events/guild-viewer";
import { isCatalogItem } from "../item-catalog/list";
import { findMap } from "../maps/detail";
import { mapKey } from "../maps/keys";
import { assertAllowedText } from "../tf2/trading/errors";
import { voteText } from "../workshop/vote-rules";
import { isObjectIdString } from "./ids";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** The fields of a row that name its page. */
export interface PageScope {
	pageId?: string | null;
	pageType?: string | null;
}

export interface PageFacts {
	/** No new comments; the ones there stay, with their likes. */
	closed: boolean;
	/** One guild's own page: moderators outside it read and do not write. */
	guildOnly?: boolean;
	/** The page itself. */
	href: string;
	/** The id its row is kept under (a map's name in lower case). */
	id: string;
	/** Whose page it is: they hear of new comments. */
	ownerId: ObjectIdT | null;
	/** The only players who may read it, next to moderators; null: anyone. */
	readers: ObjectIdT[] | null;
	title: string;
}

type Loader = (id: string) => Promise<PageFacts | null>;

const NUMBER = /^[1-9]\d{0,9}$/;

/** A page anyone reads, unless `facts` says otherwise. */
const page = (
	facts: Pick<PageFacts, "href" | "id" | "title"> & Partial<PageFacts>
): PageFacts => ({ closed: false, ownerId: null, readers: null, ...facts });

const only = (...ids: (ObjectIdT | null | undefined)[]): ObjectIdT[] =>
	ids.flatMap((id) => (id ? [id] : []));

async function loadTrade(id: string): Promise<PageFacts | null> {
	const post = await Tf2TradePostModel.findById(
		id,
		"hidden ownerId status"
	).lean();
	return (
		post &&
		page({
			closed: post.hidden || !LIVE_STATUSES.includes(post.status),
			href: `/outpost/${id}`,
			id,
			ownerId: post.ownerId,
			readers: post.hidden ? only(post.ownerId) : null,
			title: "Outpost post",
		})
	);
}

/** Rows from before a field was added don't have it, whatever the type says:
 * most events have no list of co-hosts. */
async function loadEvent(id: string): Promise<PageFacts | null> {
	const event = await EventModel.findById(
		id,
		"coHostIds deleted guildId guildOnly hostId pending title",
		WITH_GUILD_ONLY
	).lean();
	if (!event) {
		return null;
	}
	const { hostId } = event;
	const deleted = Boolean(event.deleted);
	const hosts = deleted
		? only(hostId)
		: only(hostId, ...(event.coHostIds ?? []));
	const { guildOnly } = event;
	const byHosts = deleted || event.pending ? hosts : null;
	return page({
		closed: deleted,
		guildOnly: Boolean(guildOnly),
		href: `/events/${id}`,
		id,
		ownerId: hostId ?? null,
		readers: guildOnly
			? await guildEventReaders({ ...event, deleted })
			: byHosts,
		title: event.title,
	});
}

/** A vote or a submission; a removed one is there for moderators only. */
const reviewed = (
	id: string,
	href: string,
	row: { deleted?: boolean | null; title: string; userId: ObjectIdT } | null
): PageFacts | null =>
	row &&
	page({
		closed: Boolean(row.deleted),
		href,
		id,
		ownerId: row.userId,
		readers: row.deleted ? [] : null,
		title: row.title,
	});

async function loadCollection(id: string): Promise<PageFacts | null> {
	const row = await WorkshopCollectionModel.findById(
		id,
		"deleted title userId"
	).lean();
	return row && !row.deleted
		? page({
				href: `/workshop/collections/${id}`,
				id,
				ownerId: row.userId,
				title: row.title,
			})
		: null;
}

async function loadContract(id: string): Promise<PageFacts | null> {
	const row = await PlayerContractModel.findById(
		id,
		"authorId name status"
	).lean();
	const isPublic = row?.status === "live" || row?.status === "ended";
	return (
		row &&
		page({
			href: `/workshop/contracts/${id}`,
			id,
			ownerId: row.authorId,
			readers: isPublic ? null : only(row.authorId),
			title: row.name,
		})
	);
}

loadSubtitles();

async function loadBalance(id: string): Promise<PageFacts | null> {
	const row = await BalanceSuggestionModel.findById(
		id,
		"list userId weaponId"
	).lean<{ list: BalanceListId; userId: ObjectIdT; weaponId: string }>();
	return (
		row &&
		page({
			href: `/workshop/balance/${id}`,
			id,
			ownerId: row.userId,
			title: `Suggested change: ${baseWeapon(row.list, row.weaponId)?.name ?? row.weaponId}`,
		})
	);
}

async function loadItem(id: string): Promise<PageFacts | null> {
	const item = await StoreItemModel.findById(id, "name type").lean();
	return item && isCatalogItem(item)
		? page({ href: `/items/${id}`, id, title: cleanItemName(item.name) })
		: null;
}

async function loadCoinflip(id: string): Promise<PageFacts | null> {
	const flip = await CoinflipModel.findOne(
		{ number: Number(id) },
		"hostId"
	).lean();
	return (
		flip &&
		page({
			href: `/arcade/coinflips/${id}`,
			id,
			ownerId: flip.hostId,
			title: `Coinflip #${id}`,
		})
	);
}

/** The running round is on the live page, a finished one in the history. */
async function loadJackpot(id: string): Promise<PageFacts | null> {
	const round = await JackpotModel.findOne(
		{ round: Number(id) },
		"ended"
	).lean();
	return (
		round &&
		page({
			href: round.ended ? "/arcade/jackpot/history" : "/arcade/jackpot",
			id,
			title: `Super Jackpot #${id}`,
		})
	);
}

async function loadLottery(id: string): Promise<PageFacts | null> {
	const round = await LotteryModel.findOne(
		{ number: Number(id) },
		"status"
	).lean();
	return (
		round &&
		page({
			href:
				round.status === "open" ? "/arcade/lottery" : "/arcade/lottery/history",
			id,
			title: `Lottery #${id}`,
		})
	);
}

async function loadMap(name: string): Promise<PageFacts | null> {
	const found = await findMap(name);
	return (
		found &&
		page({
			href: `/maps/${encodeURIComponent(found.map.name)}`,
			id: mapKey(found.map.name),
			title: found.map.name,
		})
	);
}

/**
 * A public support topic (#166). Only one that is public is read by anyone;
 * its title is its number, so a notice about it never repeats the ticket.
 */
async function loadTopic(id: string): Promise<PageFacts | null> {
	const topic = await SupportTopicModel.findOne(
		{ number: Number(id) },
		"hidden locked shared userId"
	).lean();
	if (!topic) {
		return null;
	}
	const isPublic = topic.shared === true && topic.hidden === false;
	return page({
		closed: topic.locked || !isPublic,
		href: `/support/topics/${id}`,
		id,
		ownerId: topic.userId,
		readers: isPublic ? null : only(topic.userId),
		title: `Support topic #${id}`,
	});
}

/** A page named by a database id, or by a number. */
const byId =
	(load: Loader): Loader =>
	async (id) =>
		isObjectIdString(id) ? await load(id.toLowerCase()) : null;
const byNumber =
	(load: Loader): Loader =>
	async (id) =>
		NUMBER.test(id) ? await load(id) : null;

const LOADERS: Readonly<Record<CommentPageType, Loader>> = {
	balance: byId(loadBalance),
	coinflip: byNumber(loadCoinflip),
	collection: byId(loadCollection),
	contract: byId(loadContract),
	event: byId(loadEvent),
	item: byId(loadItem),
	jackpot: byNumber(loadJackpot),
	lottery: byNumber(loadLottery),
	map: loadMap,
	topic: byNumber(loadTopic),
	trade: byId(loadTrade),
	vote: byId(async (id) => {
		const row = await VoteModel.findById(
			id,
			"deleted legacyId title userId"
		).lean();
		return reviewed(
			id,
			`/forum/votes/${id}`,
			row && { ...row, title: voteText(row, row.title) }
		);
	}),
	workshop: byId(async (id) =>
		reviewed(
			id,
			`/workshop/${id}`,
			await WorkshopSubmissionModel.findById(id, "deleted title userId").lean()
		)
	),
};

/** What a page is, or null when there is none. Who may read it: `readers`. */
export const loadPage = (
	type: CommentPageType,
	id: string
): Promise<PageFacts | null> => LOADERS[type](id);

/** The page whose comments a row holds; null for a post and a page gone. */
export const pageOf = async (scope: PageScope): Promise<PageFacts | null> =>
	scope.pageType && scope.pageId
		? await loadPage(scope.pageType as CommentPageType, scope.pageId)
		: null;

/** The page a row belongs to, as its thread links back to it. */
export interface PageLink {
	href: string;
	title: string;
	type: CommentPageType;
}

/** The pages of the rows of kind "page" among `posts`, by row id. */
export async function loadPageLinks(
	posts: readonly (PageScope & { _id: ObjectIdT })[]
): Promise<Map<string, PageLink>> {
	const links = await Promise.all(
		posts.map(async (post) => {
			const facts = await pageOf(post);
			return facts
				? [
						[
							String(post._id),
							{
								href: facts.href,
								title: facts.title,
								type: post.pageType as CommentPageType,
							},
						] as const,
					]
				: [];
		})
	);
	return new Map(links.flat());
}

/**
 * Who hosts the events among `posts` now, co-hosts too, by row id (#400). A
 * row itself only keeps the host of the day it was made.
 */
export async function loadEventHosts(
	posts: readonly (PageScope & { _id: ObjectIdT })[]
): Promise<Map<string, ReadonlySet<string>>> {
	const eventIds = new Map(
		posts.flatMap((post) =>
			post.pageType === "event" && post.pageId
				? [[String(post._id), post.pageId] as const]
				: []
		)
	);
	if (eventIds.size === 0) {
		return new Map();
	}
	const ids = [...eventIds.values()].map((id) => new ObjectId(id));
	const events = await EventModel.find(
		{ _id: { $in: ids } },
		"coHostIds hostId",
		WITH_GUILD_ONLY
	).lean();
	const hosts = new Map(
		events.map((event) => [
			String(event._id),
			new Set(only(event.hostId, ...(event.coHostIds ?? [])).map(String)),
		])
	);
	return new Map(
		[...eventIds].map(([rowId, eventId]) => [
			rowId,
			hosts.get(eventId) ?? new Set<string>(),
		])
	);
}

export const canReadPage = (
	{ readers }: PageFacts,
	viewer: { id: string; role: string | null | undefined } | null
): boolean =>
	readers === null ||
	(viewer !== null &&
		(hasRole(viewer.role, "mod") ||
			readers.some((id) => String(id) === viewer.id)));

/** Who may not write on a page: on the Outpost, a trade ban (#1695). */
export async function assertMayWriteOn(
	scope: PageScope,
	userId: string
): Promise<void> {
	if (scope.pageType === "trade") {
		await assertNotTradeBanned({ userId });
	}
}

/** What a page forbids in its comments: the Outpost's rules on offers. */
export function checkPageText(scope: PageScope, text: string): void {
	if (scope.pageType === "trade") {
		assertAllowedText(text, "content");
	}
}
