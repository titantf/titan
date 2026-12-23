// Player / bug reports (report.php) and content reports (report_post/comment/
// forum_comment/thread.php). Each one opens a support ticket plus an index row.
import type { ContentReportType } from "@hype/contracts/support";
import {
	ForumCommentModel,
	ForumThreadModel,
	GuestbookPostModel,
	PlayerContractModel,
	PostModel,
	ReplyModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
	type TicketRefType,
	TradePostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { type CursorQuery, cursorFilter } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { type GuildPostScope, guildPostAccess } from "../../guilds/post-access";
import { SITE_URL } from "../constants";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { supportConflict, supportNotFound } from "../errors";
import { queueTicketIssue } from "../github-issues";
import { isValidObjectId } from "../mongo";
import {
	type Actor,
	type OpenTicketInput,
	openTicket,
	viaSource,
} from "../tickets";
import { withTicketStatus } from "./shared";

/* ------------------------------ player / bug ------------------------------ */

export interface PlayerReportInput {
	description: string;
	evidence: string;
	identity: string;
	nickname: string;
}

export async function submitPlayerReport(
	actor: Actor,
	input: PlayerReportInput
) {
	const subject = `Player Report (${input.nickname})`;
	const message = `**Player Information**\n\n${input.identity}\n\n\n\n**Evidence**\n\n${input.evidence}\n\n\n\n**Details**\n\n${input.description}`;
	const ticket = await withTransaction(async (session) => {
		const t = await openTicket({
			actor,
			category: "Player Report",
			message,
			ref: { id: input.nickname.toLowerCase(), type: "player" },
			session,
			subject,
		});
		await SupportReportModel.create(
			[
				{
					kind: "player",
					steamId: actor.steamId ?? undefined,
					ticketId: t._id,
					type: subject,
					userId: actor.userId,
				},
			],
			{ session }
		);
		return t;
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.description,
		ticketNumber: ticket.number,
		title: `New Player Report #${ticket.number}: ${input.nickname}`,
	});
	return { number: ticket.number };
}

export async function submitBugReport(
	actor: Actor,
	input: { evidence: string; description: string },
	from: Pick<OpenTicketInput, "attachments" | "source"> = {}
) {
	const message = `**Evidence**\n\n${input.evidence}\n \n**Details**\n\n${input.description}`;
	const ticket = await withTransaction(async (session) => {
		const t = await openTicket({
			actor,
			category: "Bug Report",
			message,
			ref: { id: "bug", type: "bug" },
			session,
			subject: "Bug Report",
			...from,
		});
		await SupportReportModel.create(
			[
				{
					kind: "bug",
					steamId: actor.steamId ?? undefined,
					ticketId: t._id,
					type: "Bug Report",
					userId: actor.userId,
				},
			],
			{ session }
		);
		return t;
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.description,
		ticketNumber: ticket.number,
		title: `New Bug Report #${ticket.number}${viaSource(from.source)}`,
	});
	queueTicketIssue(ticket.number, ticket.category);
	return { number: ticket.number };
}

/** "My Reports" (report JOIN support_ticket), newest first. */
export async function listMyReports(userId: string, query: CursorQuery) {
	const docs = await SupportReportModel.find({
		userId,
		...cursorFilter(query.cursor),
	})
		.sort({ _id: -1 })
		.limit(query.limit + 1)
		.lean();
	return withTicketStatus(docs, query.limit);
}

/* --------------------------- content reports ----------------------------- */

type TargetFilter = Record<string, unknown>;
type TargetDoc = Record<string, unknown> | null;

/** Reported content lives in the social and forum collections (typed models). */
const CONTENT_TARGETS: Record<
	ContentReportType,
	{
		category: string;
		label: string;
		find: (filter: TargetFilter) => Promise<TargetDoc>;
		subject: (id: string) => string;
		link: (id: string, doc: Record<string, unknown> | null) => string;
		linkText: string;
		discord: string;
	}
> = {
	contract: {
		category: "Report Contract",
		discord: "New Workshop Contract Report",
		label: "Workshop contract",
		link: (id) => `${SITE_URL}/workshop/contracts/${id}`,
		linkText: "Link to Contract",
		find: (f) => PlayerContractModel.findOne(f).lean<TargetDoc>(),
		subject: (id) => `Workshop Contract #${id}`,
	},
	comment: {
		category: "Report Comment",
		discord: "New Post Comment Report",
		label: "Comment",
		link: (_id, doc) => `${SITE_URL}/activity/${String(doc?.postId ?? "")}`,
		linkText: "Link to Post",
		// A comment's old number is `legacyCommentId` among the posts (#1416).
		find: ({ legacyId, ...f }) =>
			ReplyModel.findOne(
				legacyId === undefined ? f : { ...f, legacyCommentId: legacyId }
			).lean<TargetDoc>(),
		subject: (id) => `Comment #${id}`,
	},
	forum_comment: {
		category: "Report Comment",
		discord: "New Forum Comment Report",
		label: "Forum comment",
		link: (id, doc) =>
			`${SITE_URL}/forum/thread/${String(doc?.threadId ?? "")}#comment-${id}`,
		linkText: "Link to Post",
		find: (f) => ForumCommentModel.findOne(f).lean<TargetDoc>(),
		subject: (id) => `Comment #${id}`,
	},
	forum_thread: {
		category: "Report Thread",
		discord: "New Forum Thread Report",
		label: "Thread",
		link: (id) => `${SITE_URL}/forum/thread/${id}`,
		linkText: "Link to Thread",
		find: (f) => ForumThreadModel.findOne(f).lean<TargetDoc>(),
		subject: (id) => `Thread #${id}`,
	},
	post: {
		category: "Report Post",
		discord: "New Post Report",
		label: "Post",
		link: (id) => `${SITE_URL}/activity/${id}`,
		linkText: "Link to Post",
		find: (f) =>
			PostModel.findOne(f, null, {
				...WITH_GUILD_ONLY,
				...WITH_GUESTBOOK,
			}).lean<TargetDoc>(),
		subject: (id) => `Post #${id}`,
	},
	profile_comment: {
		category: "Report Comment",
		discord: "New Profile Comment Report",
		label: "Comment",
		link: (id, doc) => `${SITE_URL}/activity/${String(doc?._id ?? id)}`,
		linkText: "Link to Post",
		// A guestbook post; an old one's number is `legacyWallId` (#1552).
		find: ({ legacyId, ...f }) =>
			GuestbookPostModel.findOne(
				legacyId === undefined ? f : { ...f, legacyWallId: legacyId }
			).lean<TargetDoc>(),
		subject: (id) => `Profile Comment #${id}`,
	},
	trade_post: {
		category: "Report Trade Post",
		discord: "New Trade Post Report",
		label: "Trade post",
		link: (id) => `${SITE_URL}/market/posts/${id}`,
		linkText: "Link to Trade Post",
		// Trade posts have no legacy ids: only an ObjectId can match.
		find: async (f) =>
			typeof f._id === "string"
				? await TradePostModel.findOne({ _id: f._id }).lean<TargetDoc>()
				: null,
		subject: (id) => `Trade Post #${id}`,
	},
};

/** Posts and their comments exist for who may read them (guilds/post-access). */
async function isReadable(
	actor: Actor,
	type: ContentReportType,
	doc: Record<string, unknown>
): Promise<boolean> {
	if (!(type === "comment" || type === "post" || type === "profile_comment")) {
		return true;
	}
	const scope: GuildPostScope | null =
		type === "comment"
			? await PostModel.findById(
					doc.postId,
					"guestbookOfId guildId guildOnly",
					{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK }
				).lean()
			: doc;
	const viewer = { id: actor.userId, role: actor.role };
	return (await guildPostAccess(scope ?? {}, viewer)) !== "none";
}

async function findTarget(
	actor: Actor,
	type: ContentReportType,
	id: string
): Promise<{ checked: boolean; doc: Record<string, unknown> | null }> {
	const filter = isValidObjectId(id)
		? { _id: id }
		: { legacyId: Number.isSafeInteger(Number(id)) ? Number(id) : id };
	const doc = await CONTENT_TARGETS[type].find(filter);
	return {
		checked: true,
		doc: doc && (await isReadable(actor, type, doc)) ? doc : null,
	};
}

/** report_post / report_comment / report_forum_comment / report_thread (merged). */
export async function submitContentReport(
	actor: Actor,
	input: { type: ContentReportType; targetId: string; reason: string }
) {
	const target = CONTENT_TARGETS[input.type];
	const { checked, doc } = await findTarget(actor, input.type, input.targetId);
	if (checked && !doc) {
		throw supportNotFound(`${target.label} not found.`);
	}
	const refType: TicketRefType = input.type;
	const existing = await SupportTicketModel.exists({
		"ref.id": input.targetId,
		"ref.type": refType,
		status: { $ne: TICKET_STATUS.closed },
		userId: actor.userId,
	});
	if (existing) {
		throw supportConflict(
			"ALREADY_REPORTED",
			"You have already reported this. Staff will review it soon."
		);
	}
	const message = `[${target.linkText}](${target.link(input.targetId, doc)})\n \n${input.reason}`;
	const ticket = await openTicket({
		actor,
		category: target.category,
		message,
		ref: { id: input.targetId, type: refType },
		subject: target.subject(input.targetId),
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.reason,
		ticketNumber: ticket.number,
		title: `${target.discord} #${ticket.number}`,
	});
	return { number: ticket.number };
}
