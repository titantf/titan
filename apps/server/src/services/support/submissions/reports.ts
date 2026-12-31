// Player / bug reports (report.php) and content reports (report_post/comment/
// forum_comment/thread.php). A bug report is kept with the bug reports, the
// others with the player reports (../cases.ts, #1629), each with an index row.
import type { ContentReportType } from "@hype/contracts/support";
import {
	ForumCommentModel,
	ForumThreadModel,
	GroupMessageModel,
	GuestbookPostModel,
	PlayerContractModel,
	PlayerReportModel,
	PostModel,
	PrivateMessageModel,
	ReplyModel,
	SupportReportModel,
	TICKET_STATUS,
	type TicketRefType,
	TradeOfferModel,
	TradePostModel,
	TradeRatingModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_PAGE_THREADS,
} from "@hype/db";
import { type CursorQuery, cursorFilter } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { reportedTheme } from "../../flair/own-theme/reported";
import { reportedLook } from "../../flair/pieces/pictures";
import {
	reportedImage,
	reportedImageHref,
	reportedImageUrl,
} from "../../gallery/reported";
import { type GuildPostScope, guildPostAccess } from "../../guilds/post-access";
import { SITE_URL } from "../constants";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { supportConflict, supportNotFound } from "../errors";
import { queueTicketIssue } from "../github-issues";
import {
	type ClientSession,
	isValidObjectId,
	LOCK_TX,
	lockSends,
} from "../mongo";
import {
	type Actor,
	type OpenTicketInput,
	openTicket,
	viaSource,
} from "../tickets";
import {
	groupMessageRecord,
	mayReportGroupMessage,
} from "./group-message-record";
import { mayReportMessage, messageRecord } from "./message-record";
import { reportedPlayer } from "./reported-player";
import { withTicketStatus } from "./shared";
import { mayReportTrade, tradeRecord } from "./trade-record";

/**
 * Opens the case with its index row, the line under "My reports". Both or
 * neither. `check` runs first in the transaction and may refuse the report.
 */
const openReport = (
	kind: "bug" | "player",
	input: OpenTicketInput,
	check?: (session: ClientSession) => Promise<void>
) =>
	withTransaction(async (session) => {
		await check?.(session);
		const ticket = await openTicket({ ...input, session });
		await SupportReportModel.create(
			[
				{
					kind,
					steamId: input.actor.steamId ?? undefined,
					ticketId: ticket._id,
					type: input.subject,
					userId: input.actor.userId,
				},
			],
			{ session }
		);
		return ticket;
	}, LOCK_TX);

/* ------------------------------ player / bug ------------------------------ */

export interface PlayerReportInput {
	description: string;
	evidence: string;
	identity: string;
	nickname: string;
	/** The reported player, when the form was opened for one (#2061). */
	steamId?: string;
}

export async function submitPlayerReport(
	actor: Actor,
	input: PlayerReportInput
) {
	const { intro, nickname } = await reportedPlayer(actor, input);
	const subject = `Player Report (${nickname})`;
	const message = `**Player Information**\n\n${intro}${input.identity}\n\n\n\n**Evidence**\n\n${input.evidence}\n\n\n\n**Details**\n\n${input.description}`;
	const ticket = await openReport("player", {
		actor,
		category: "Player Report",
		message,
		ref: {
			id: nickname.toLowerCase(),
			steamId: input.steamId,
			type: "player",
		},
		subject,
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.description,
		ticketNumber: ticket.number,
		title: `New Player Report #${ticket.number}: ${nickname}`,
	});
	return { number: ticket.number };
}

export async function submitBugReport(
	actor: Actor,
	input: { evidence: string; description: string },
	from: Pick<OpenTicketInput, "attachments" | "source"> = {}
) {
	const message = `**Evidence**\n\n${input.evidence}\n \n**Details**\n\n${input.description}`;
	const ticket = await openReport("bug", {
		actor,
		category: "Bug Report",
		message,
		ref: { id: "bug", type: "bug" },
		subject: "Bug Report",
		...from,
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
	gallery_picture: {
		category: "Report Picture",
		discord: "New Gallery Picture Report",
		label: "Picture",
		link: (_id, doc) => String(doc?.href ?? SITE_URL),
		linkText: "Link to Picture",
		// By its set and key: no ObjectId, and no old number.
		find: async ({ legacyId }) => {
			const image =
				typeof legacyId === "string" ? await reportedImage(legacyId) : null;
			return image
				? {
						file: reportedImageUrl(image, 1600),
						href: `${SITE_URL}${reportedImageHref(image)}`,
					}
				: null;
		},
		subject: (id) => `Gallery Picture ${id}`,
	},
	group_message: {
		category: "Report Message",
		discord: "New Group Message Report",
		label: "Message",
		// Its page is the members' own: staff get the sender instead.
		link: (_id, doc) =>
			`${SITE_URL}/admin/users/${String(doc?.senderId ?? "")}`,
		linkText: "Link to Sender",
		find: async (f) =>
			typeof f._id === "string"
				? await GroupMessageModel.findOne({ _id: f._id }).lean<TargetDoc>()
				: null,
		subject: (id) => `Group Message #${id}`,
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
	private_message: {
		category: "Report Message",
		discord: "New Private Message Report",
		label: "Message",
		// Its page is the two players' own: staff get the sender instead.
		link: (_id, doc) =>
			`${SITE_URL}/admin/users/${String(doc?.senderId ?? "")}`,
		linkText: "Link to Sender",
		find: async (f) =>
			typeof f._id === "string"
				? await PrivateMessageModel.findOne({ _id: f._id }).lean<TargetDoc>()
				: null,
		subject: (id) => `Private Message #${id}`,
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
	profile_look: {
		category: "Report Profile Design",
		discord: "New Profile Design Report",
		label: "Design",
		link: (id) => `${SITE_URL}/u/${id}`,
		linkText: "Link to Profile",
		// By the owner's SteamID, which is no ObjectId and too long for a number.
		find: async ({ legacyId }) =>
			typeof legacyId === "string" ? await reportedLook(legacyId) : null,
		subject: (id) => `Profile Design of ${id}`,
	},
	profile_theme: {
		category: "Report Profile Theme",
		discord: "New Profile Theme Report",
		label: "Theme",
		link: (_id, doc) => `${SITE_URL}/u/${String(doc?.steamId ?? "")}`,
		linkText: "Link to Profile",
		find: async (f) =>
			typeof f._id === "string" ? await reportedTheme(f._id) : null,
		subject: (id) => `Profile Theme #${id}`,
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
	trade_offer: {
		category: "Report Trade",
		discord: "New Trade Report",
		label: "Trade",
		link: () => `${SITE_URL}/trading/history`,
		linkText: "Link to Trades",
		// The participants find it by its id only.
		find: async (f) =>
			typeof f._id === "string"
				? await TradeOfferModel.findOne({ _id: f._id }).lean<TargetDoc>()
				: null,
		subject: (id) => `Trade #${id}`,
	},
	trade_rating: {
		category: "Report Trade",
		discord: "New Trade Rating Report",
		label: "Rating",
		link: () => `${SITE_URL}/trading/history`,
		linkText: "Link to Trades",
		find: async (f) =>
			typeof f._id === "string"
				? await TradeRatingModel.findOne({
						_id: f._id,
						removedAt: null,
					}).lean<TargetDoc>()
				: null,
		subject: (id) => `Trade Rating #${id}`,
	},
};

const isTradeReport = (type: ContentReportType) =>
	type === "trade_offer" || type === "trade_rating";

/**
 * Posts and their comments exist for who may read them (guilds/post-access),
 * a trade and a rating for the players they are about (./trade-record.ts), a
 * private message for the player who got it (./message-record.ts), a guild or
 * group message for those in the chat (./group-message-record.ts).
 */
async function isReadable(
	actor: Actor,
	type: ContentReportType,
	doc: Record<string, unknown>
): Promise<boolean> {
	if (isTradeReport(type)) {
		return mayReportTrade(actor, type, doc);
	}
	if (type === "private_message") {
		return mayReportMessage(actor, doc);
	}
	if (type === "group_message") {
		return await mayReportGroupMessage(actor, doc);
	}
	if (!(type === "comment" || type === "post" || type === "profile_comment")) {
		return true;
	}
	const scope: GuildPostScope | null =
		type === "comment"
			? await PostModel.findById(
					doc.postId,
					"guestbookOfId guildId guildOnly pageId pageType",
					{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_PAGE_THREADS }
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

/** What staff need next to the reason: the trade, the message, or the pictures shown. */
async function recordOf(
	actor: Actor,
	type: ContentReportType,
	doc: Record<string, unknown>
): Promise<string> {
	if (isTradeReport(type)) {
		return `${await tradeRecord(actor, type, doc)}\n\n**Report**\n\n`;
	}
	if (type === "private_message") {
		return `${await messageRecord(doc)}\n\n**Report**\n\n`;
	}
	if (type === "group_message") {
		return `${await groupMessageRecord(actor, doc)}\n\n**Report**\n\n`;
	}
	if (type === "gallery_picture") {
		return `[Picture file](${String(doc.file)})\n\n`;
	}
	if (type === "profile_look" && Array.isArray(doc.pictures)) {
		const links = doc.pictures.map((url) => `[Picture in the design](${url})`);
		return `${links.join("\n")}\n\n`;
	}
	return type === "profile_theme" && doc.picture
		? `[Picture in the theme](${String(doc.picture)})\n\n`
		: "";
}

/** One open report per player and thing reported. */
async function assertNotReported(
	userId: string,
	ref: { id: string; type: TicketRefType },
	session?: ClientSession
) {
	const existing = await PlayerReportModel.exists({
		"ref.id": ref.id,
		"ref.type": ref.type,
		status: { $ne: TICKET_STATUS.closed },
		userId,
	}).session(session ?? null);
	if (existing) {
		throw supportConflict(
			"ALREADY_REPORTED",
			"You have already reported this. Staff will review it soon."
		);
	}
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
	const ref = { id: input.targetId, type: input.type };
	await assertNotReported(actor.userId, ref);
	const record = doc ? await recordOf(actor, input.type, doc) : "";
	const message = `[${target.linkText}](${target.link(input.targetId, doc)})\n \n${record}${input.reason}`;
	const ticket = await openReport(
		"player",
		{
			actor,
			category: target.category,
			message,
			ref,
			subject: target.subject(input.targetId),
		},
		// Sent from two tabs at once, both passed the check above.
		async (session) => {
			await lockSends(
				`content-report:${actor.userId}:${ref.type}:${ref.id}`,
				session
			);
			await assertNotReported(actor.userId, ref, session);
		}
	);
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.reason,
		ticketNumber: ticket.number,
		title: `${target.discord} #${ticket.number}`,
	});
	return { number: ticket.number };
}
