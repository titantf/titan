// Read side of community votes: Voting Board, "my votes" and the detail page.
// Tallies are computed in MongoDB ($group per option/ticket flag) — result
// rows are never loaded wholesale.

import {
	mongoose,
	type ReviewResult,
	type Vote,
	VoteCommentModel,
	VoteModel,
	VoteOptionModel,
	VoteResultModel,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { asShown } from "../../lib/staff-buttons";
import { renderContentMarkdown } from "../core/format";
import { phraseSearch, SEARCH_MAX_TIME_MS } from "../core/text-search";

import {
	type Actor,
	type AuthorView,
	authorOf,
	deletedFilter,
	inSearchSlot,
	isModerator,
	loadAuthors,
	notFoundError,
	type ObjectId,
	toObjectId,
} from "./common";
import { countVotingTickets } from "./tickets";
import {
	isExpired,
	isResolved,
	isVotingOpen,
	type OptionRef,
	percentOf,
	summarizeTally,
	type TallyRow,
	voteStatusLabel,
} from "./vote-rules";

/** The Voting Board shows at most this many votes (most viewed first). */
export const BOARD_LIMIT = 500;

type LeanVote = Vote & { _id: ObjectId };

export async function findVisibleVote(
	id: string,
	actor: Actor | null
): Promise<LeanVote> {
	if (!mongoose.Types.ObjectId.isValid(id)) {
		throw notFoundError("Vote");
	}
	const vote = await VoteModel.findById(id).lean();
	if (!vote || (vote.deleted && !isModerator(actor?.role))) {
		throw notFoundError("Vote");
	}
	return vote;
}

export const canEditVote = (vote: { userId: unknown }, actor: Actor | null) =>
	Boolean(
		actor && (String(vote.userId) === actor.id || isModerator(actor.role))
	);

/* ------------------------------ aggregation ------------------------------- */

interface OptionRow extends OptionRef {
	text: string;
}

async function optionsByVote(voteIds: ObjectId[]) {
	const options = await VoteOptionModel.find(
		{ voteId: { $in: voteIds } },
		{ position: 1, text: 1, voteId: 1 }
	)
		.sort("position _id")
		.lean();
	const map = new Map<string, OptionRow[]>();
	for (const o of options) {
		const list = map.get(String(o.voteId)) ?? [];
		list.push({ id: String(o._id), position: o.position ?? 0, text: o.text });
		map.set(String(o.voteId), list);
	}
	return map;
}

/** Result rows grouped per (vote, option, ticket flag) — one row per group. */
async function tallyRowsByVote(voteIds: ObjectId[]) {
	const groups = await VoteResultModel.aggregate<{
		_id: { optionId: ObjectId; ticket: boolean; voteId: ObjectId };
		n: number;
	}>([
		{ $match: { voteId: { $in: voteIds } } },
		{
			$group: {
				_id: {
					optionId: "$optionId",
					ticket: { $eq: ["$votingTicket", true] },
					voteId: "$voteId",
				},
				n: { $sum: 1 },
			},
		},
	]);
	const map = new Map<string, TallyRow[]>();
	for (const g of groups) {
		const key = String(g._id.voteId);
		const list = map.get(key) ?? [];
		list.push({
			n: g.n,
			optionId: String(g._id.optionId),
			ticket: g._id.ticket,
		});
		map.set(key, list);
	}
	return map;
}

/** Vote ids (of `voteIds`) where `userId` cast a normal (non-ticket) ballot. */
async function respondedVoteIds(
	voteIds: ObjectId[],
	userId: string
): Promise<Set<string>> {
	const ids = await VoteResultModel.distinct("voteId", {
		userId: toObjectId(userId),
		voteId: { $in: voteIds },
		votingTicket: { $ne: true },
	});
	return new Set(ids.map(String));
}

/* --------------------------------- board ---------------------------------- */

/** GET /votes — Voting Board: featured, open and closed cards. */
export async function listVotes(actor: Actor | null, search?: string) {
	const filter: Record<string, unknown> = deletedFilter(
		isModerator(actor?.role)
	);
	const q = search?.trim();
	if (q) {
		// Phrase match on the vote_search text index (not an unanchored regex).
		filter.$text = phraseSearch(q.slice(0, 100));
	}
	const board = () =>
		VoteModel.find(filter)
			.sort("-views -_id")
			.limit(BOARD_LIMIT)
			.maxTimeMS(q ? SEARCH_MAX_TIME_MS : 0)
			.lean();
	const votes = await (q ? inSearchSlot(board) : board());
	const voteIds = votes.map((v) => v._id);
	const [options, tallies, responded] = await Promise.all([
		optionsByVote(voteIds),
		tallyRowsByVote(voteIds),
		actor
			? respondedVoteIds(voteIds, actor.id)
			: Promise.resolve(new Set<string>()),
	]);
	const now = Date.now();
	const cards = votes.map((v) => {
		const key = String(v._id);
		const opts = options.get(key) ?? [];
		const t = summarizeTally(opts, tallies.get(key) ?? []);
		const didRespond = responded.has(key);
		const distribution = didRespond
			? opts
					.map((o) => ({
						optionId: o.id,
						percentage: percentOf(t.counts.get(o.id)?.count ?? 0, t.votes),
						text: o.text,
						winner: t.winnerId === o.id,
					}))
					.filter((d) => d.percentage > 0)
			: null;
		const result = (v.result ?? "pending") as ReviewResult;
		const expired = isExpired(v, now);
		return {
			allowMultiple: Boolean(v.allowMultiple),
			allowVotingTickets: Boolean(v.allowVotingTickets),
			banner: v.banner ?? "",
			createdAt: v.createdAt,
			deleted: Boolean(v.deleted),
			distribution,
			endsAt: v.endsAt ?? null,
			expired,
			id: key,
			maxReward: v.maxReward ?? 0,
			minReward: v.minReward ?? 0,
			official: Boolean(v.official),
			responded: didRespond,
			result,
			statusLabel: voteStatusLabel(result, expired),
			tags: v.tags ?? [],
			title: v.title,
			views: v.views ?? 0,
			votes: t.votes,
			votingTickets: t.tickets,
		};
	});
	const isClosed = (c: (typeof cards)[number]) =>
		c.expired || isResolved(c.result);
	return {
		closed: cards.filter(isClosed),
		featured: cards.filter((c) => c.official && !isClosed(c)),
		open: cards.filter((c) => !(c.official || isClosed(c))),
	};
}

/** GET /votes/mine — legacy votes_my.php (any signed-in user), newest first. */
export async function listMyVotes(
	actor: Actor,
	{ cursor, limit }: { cursor?: string; limit: number }
) {
	const docs = await VoteModel.find({
		userId: toObjectId(actor.id),
		...cursorFilter(cursor, "createdAt", -1),
	})
		.sort("-createdAt -_id")
		.limit(limit + 1)
		.lean();
	const page = cursorPage(docs, limit, (v) => ({ id: v._id, v: v.createdAt }));
	return {
		items: page.items.map((v) => ({
			createdAt: v.createdAt,
			deleted: Boolean(v.deleted),
			endsAt: v.endsAt ?? null,
			id: String(v._id),
			result: (v.result ?? "pending") as ReviewResult,
			tags: v.tags ?? [],
			title: v.title,
			views: v.views ?? 0,
		})),
		nextCursor: page.nextCursor,
	};
}

/* --------------------------------- detail --------------------------------- */

/** Public fields of a vote document. */
function voteView(vote: LeanVote, author: AuthorView) {
	return {
		allowMultiple: Boolean(vote.allowMultiple),
		allowVotingTickets: Boolean(vote.allowVotingTickets),
		author,
		banner: vote.banner ?? "",
		createdAt: vote.createdAt,
		deleted: Boolean(vote.deleted),
		description: vote.description ?? "",
		descriptionHtml: renderContentMarkdown(vote.description ?? ""),
		endsAt: vote.endsAt ?? null,
		id: String(vote._id),
		maxReward: vote.maxReward ?? 0,
		minReward: vote.minReward ?? 0,
		official: Boolean(vote.official),
		parentId: vote.parentId ? String(vote.parentId) : null,
		remarks: vote.remarks ?? "",
		repeatInterval: vote.repeatInterval ?? "0",
		result: (vote.result ?? "pending") as ReviewResult,
		tags: vote.tags ?? [],
		title: vote.title,
	};
}

async function uniqueVoters(voteId: ObjectId): Promise<number> {
	const [row] = await VoteResultModel.aggregate<{ n: number }>([
		{ $match: { voteId } },
		{ $group: { _id: "$userId" } },
		{ $count: "n" },
	]);
	return row?.n ?? 0;
}

/** The viewer's own rows (normal ballot + ticket rows) on one vote. */
function myRows(voteId: ObjectId, actor: Actor | null) {
	if (!actor) {
		return Promise.resolve([]);
	}
	return VoteResultModel.find(
		{ userId: toObjectId(actor.id), voteId },
		{ createdAt: 1, optionId: 1, reward: 1, votingTicket: 1 }
	)
		.sort({ _id: 1 })
		.lean();
}

/** GET /votes/:id — detail (+ views+1 when `countView`). */
export async function getVoteDetail(
	id: string,
	actor: Actor | null,
	{ countView = true } = {}
) {
	const found = await findVisibleVote(id, actor);
	const vote = countView
		? ((await VoteModel.findByIdAndUpdate(
				found._id,
				{ $inc: { views: 1 } },
				{ returnDocument: "after" }
			).lean()) ?? found)
		: found;
	const [options, tallies, voters, mine, ticketBalance, authors, commentCount] =
		await Promise.all([
			optionsByVote([vote._id]),
			tallyRowsByVote([vote._id]),
			uniqueVoters(vote._id),
			myRows(vote._id, actor),
			actor ? countVotingTickets(actor.id) : Promise.resolve(0),
			loadAuthors([vote.userId]),
			VoteCommentModel.countDocuments({ voteId: vote._id }),
		]);
	const opts = options.get(String(vote._id)) ?? [];
	const t = summarizeTally(opts, tallies.get(String(vote._id)) ?? []);
	const myNormal = mine.filter((r) => !r.votingTicket);
	const responded = myNormal.length > 0;
	const expired = isExpired(vote);
	const resultsHidden = Boolean(actor) && !responded && !expired;
	const byText = [...opts].sort((a, b) => a.text.localeCompare(b.text));
	const textOf = new Map(opts.map((o) => [o.id, o.text]));
	const shown = asShown(actor);
	const mod = isModerator(shown?.role);
	const owner = Boolean(actor && String(vote.userId) === actor.id);
	const result = (vote.result ?? "pending") as ReviewResult;
	return {
		commentCount,
		expired,
		me: actor
			? {
					responded,
					reward: myNormal[0]?.reward ?? 0,
					ticketBalance,
					ticketsUsed: mine.length - myNormal.length,
					votedAt: myNormal[0]?.createdAt ?? null,
					votedFor: myNormal.map((r) => textOf.get(String(r.optionId)) ?? "?"),
				}
			: null,
		options: byText.map((o) => ({ id: o.id, text: o.text })),
		permissions: {
			canAccept: mod && result !== "accepted",
			canClose: mod || (owner && result !== "accepted"),
			canEdit: canEditVote(vote, shown),
		},
		results: resultsHidden
			? null
			: byText.map((o) => {
					const c = t.counts.get(o.id) ?? { count: 0, tickets: 0 };
					return {
						count: c.count,
						optionId: o.id,
						percentage: percentOf(c.count, t.votes),
						text: o.text,
						ticketCount: c.tickets,
						winner: t.winnerId === o.id,
					};
				}),
		resultsHidden,
		stats: {
			uniqueVoters: voters,
			views: vote.views ?? 0,
			votes: t.votes,
			votingTickets: t.tickets,
		},
		vote: voteView(vote, authorOf(authors, vote.userId)),
		votingOpen: isVotingOpen(vote),
	};
}
