// What a content report is about (#529), for the report's page on the staff
// console: the text as staff see it (removed and folded content too), its
// author, where it is, whether it is up, and how many other open reports are
// about the same thing. Posts, comments and forum content come from the staff
// readers of /admin/posts and /admin/forum, so `can` follows their rules and
// their own routes remove and restore. The other kinds have a staff action of
// their own elsewhere, or none: they carry no action here.
import type {
	ReportedContent,
	ReportedItem,
} from "@hype/contracts/admin-reports";
import { pieceOfId, uploadOfPiece } from "@hype/contracts/flair-piece";
import type {
	StaffContentKind,
	StaffRemovalFields,
	StaffReplyRow,
	StaffThreadDetail,
} from "@hype/contracts/staff-content";
import {
	CONTENT_REPORT_TYPES,
	type ContentReportType,
} from "@hype/contracts/support";
import {
	ForumCommentModel,
	ForumThreadModel,
	GroupMessageModel,
	GuestbookPostModel,
	LookPieceModel,
	PlayerContractModel,
	PlayerReportModel,
	PostModel,
	PrivateMessageModel,
	ReplyModel,
	ThemeDesignModel,
	TICKET_STATUS,
	TradeOfferModel,
	TradePostModel,
	TradeRatingModel,
	UserModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { createdIsoOf, isoOrNull } from "@hype/db/lib/created-at";
import { isObjectIdString } from "@hype/db/lib/text";

import { reportedTheme } from "../flair/own-theme/reported";
import { reportedLook } from "../flair/pieces/pictures";
import { ForumError } from "../forum/errors";
import { getStaffReplyRow, getStaffThread } from "../forum/staff-lists";
import { getStaffContentRow } from "../social/staff-content";
import {
	loadPeople,
	type People,
	type StaffModerator,
	toAuthor,
	toPerson,
} from "../staff-content/shared";
import type { ObjectIdType } from "./mongo";
import { withLastEdit } from "./reported-edits";
import { pictureItem } from "./reported-picture";

type Read = (id: string, actor: StaffModerator) => Promise<ReportedItem | null>;

interface Dated {
	_id: ObjectIdType;
	createdAt?: Date;
}

/** "taken_down" → "Taken down". */
const words = (value: string) =>
	`${value.charAt(0).toUpperCase()}${value.slice(1).replaceAll("_", " ")}`;

/* ------------------------ posts, comments, forum -------------------------- */

const removalOf = (row: StaffRemovalFields): StaffRemovalFields => ({
	can: row.can,
	removalReason: row.removalReason,
	removedAt: row.removedAt,
	removedBy: row.removedBy,
	state: row.state,
});

async function socialItem(
	kind: StaffContentKind,
	id: string,
	actor: StaffModerator
): Promise<ReportedItem | null> {
	const row = await getStaffContentRow(kind, id, actor);
	return row
		? {
				...removalOf(row),
				author: row.author,
				createdAt: row.createdAt,
				href: row.href,
				id: row.id,
				staffKind: kind,
				status: null,
				text: row.message,
				title: null,
			}
		: null;
}

const forumItem = (
	staffKind: "reply" | "thread",
	row: StaffReplyRow | StaffThreadDetail,
	title: string
): ReportedItem => ({
	...removalOf(row),
	author: row.author,
	createdAt: row.createdAt,
	href: row.href,
	id: row.id,
	staffKind,
	status: null,
	text: row.message,
	title,
});

/** The forum's readers throw a 404 for what does not exist. */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
	try {
		return await read;
	} catch (error) {
		if (error instanceof ForumError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/* ------------------------------ other kinds ------------------------------- */

/** Up, with no staff action on the report's page. */
const UP: StaffRemovalFields = {
	can: { remove: false, restore: false },
	removalReason: null,
	removedAt: null,
	removedBy: null,
	state: "visible",
};

const takenDown = (
	people: People,
	by: ObjectIdType | null | undefined,
	at: Date | null | undefined,
	reason: string | null | undefined
): StaffRemovalFields => ({
	...UP,
	removalReason: reason || null,
	removedAt: isoOrNull(at),
	removedBy: toPerson(people, by),
	state: "removedByStaff",
});

async function contractItem(id: string): Promise<ReportedItem | null> {
	const doc = await PlayerContractModel.findById(id).lean<
		Dated & {
			authorId: ObjectIdType;
			closedAt?: Date;
			description?: string;
			name: string;
			review?: { reason?: string; reviewerId?: ObjectIdType };
			status: string;
		}
	>();
	if (!doc) {
		return null;
	}
	const by = doc.review?.reviewerId;
	const people = await loadPeople([doc.authorId, by]);
	return {
		...(doc.status === "taken_down"
			? takenDown(people, by, doc.closedAt, doc.review?.reason)
			: UP),
		author: toAuthor(people, doc.authorId),
		createdAt: createdIsoOf(doc),
		href: `/workshop/contracts/${id}`,
		id,
		staffKind: null,
		status: words(doc.status),
		text: doc.description ?? "",
		title: doc.name,
	};
}

/** Why a trade post is closed, in words. */
const CLOSED_WORDS: Record<string, string> = {
	expired: "Expired",
	guild: "Closed, its owner is not in the guild it was for",
	items_gone: "Closed, its items are gone",
	owner: "Closed by its owner",
	staff: "Closed by staff",
};

async function tradePostItem(id: string): Promise<ReportedItem | null> {
	const doc = await TradePostModel.findById(id, null, WITH_GUILD_ONLY).lean<
		Dated & {
			closedAt?: Date;
			closedById?: ObjectIdType;
			closedReason?: string;
			notes?: string;
			staffReason?: string;
			status: string;
			userId: ObjectIdType;
		}
	>();
	if (!doc) {
		return null;
	}
	const people = await loadPeople([doc.userId, doc.closedById]);
	const closed = doc.status === "closed" ? doc.closedReason : undefined;
	return {
		...(closed === "staff"
			? takenDown(people, doc.closedById, doc.closedAt, doc.staffReason)
			: UP),
		author: toAuthor(people, doc.userId),
		createdAt: createdIsoOf(doc),
		href: `/market/posts/${id}`,
		id,
		staffKind: null,
		status: CLOSED_WORDS[closed ?? ""] ?? words(doc.status),
		text: doc.notes ?? "",
		title: null,
	};
}

async function tradeItem(id: string): Promise<ReportedItem | null> {
	const doc = await TradeOfferModel.findById(id).lean<
		Dated & { message?: string; senderId: ObjectIdType; status: string }
	>();
	if (!doc) {
		return null;
	}
	const people = await loadPeople([doc.senderId]);
	return {
		...UP,
		author: toAuthor(people, doc.senderId),
		createdAt: createdIsoOf(doc),
		// Only the two players can open a trade.
		href: null,
		id,
		staffKind: null,
		status: words(doc.status),
		text: doc.message ?? "",
		title: null,
	};
}

async function ratingItem(id: string): Promise<ReportedItem | null> {
	const doc = await TradeRatingModel.findById(id).lean<
		Dated & {
			comment?: string;
			ratedId: ObjectIdType;
			raterId: ObjectIdType;
			removedAt?: Date | null;
			removedById?: ObjectIdType | null;
			removeReason?: string | null;
			value: string;
		}
	>();
	if (!doc) {
		return null;
	}
	const people = await loadPeople([doc.ratedId, doc.raterId, doc.removedById]);
	const { steamId } = toAuthor(people, doc.ratedId);
	return {
		...(doc.removedAt
			? takenDown(people, doc.removedById, doc.removedAt, doc.removeReason)
			: UP),
		author: toAuthor(people, doc.raterId),
		createdAt: createdIsoOf(doc),
		href: steamId ? `/u/${steamId}/trades` : null,
		id,
		staffKind: null,
		status: null,
		text: doc.comment ?? "",
		title: words(doc.value),
	};
}

async function themeItem(id: string): Promise<ReportedItem | null> {
	const doc = await ThemeDesignModel.findById(id, {
		createdAt: 1,
		name: 1,
		userId: 1,
	}).lean<Dated & { name: string; userId: ObjectIdType }>();
	if (!doc) {
		return null;
	}
	const [people, worn] = await Promise.all([
		loadPeople([doc.userId]),
		reportedTheme(id),
	]);
	const author = toAuthor(people, doc.userId);
	return {
		...UP,
		author,
		createdAt: createdIsoOf(doc),
		href: author.steamId ? `/u/${author.steamId}` : null,
		id,
		staffKind: null,
		status: worn ? "Worn now" : "Not worn now",
		text: null,
		title: doc.name,
	};
}

/**
 * The player's own designs with a picture, by their SteamID (#1630): the one
 * they wore last. The report's own text links the pictures.
 */
async function lookItem(steamId: string): Promise<ReportedItem | null> {
	const user = await UserModel.findOne({ steamId }, { _id: 1 }).lean<{
		_id: ObjectIdType;
	}>();
	if (!user) {
		return null;
	}
	const [designs, people, worn] = await Promise.all([
		LookPieceModel.find({ userId: user._id })
			.sort({ wornAt: -1 })
			.lean<(Dated & { name: string; piece: string })[]>(),
		loadPeople([user._id]),
		reportedLook(steamId),
	]);
	const design = designs.find(({ piece }) => uploadOfPiece(pieceOfId(piece)));
	return design
		? {
				...UP,
				author: toAuthor(people, user._id),
				createdAt: createdIsoOf(design),
				href: `/u/${steamId}`,
				id: steamId,
				staffKind: null,
				status: worn ? "Worn now" : "Not worn now",
				text: null,
				title: design.name,
			}
		: null;
}

type MessageDoc = Dated & { senderId: ObjectIdType; text: string };

const MESSAGE_FIELDS = { createdAt: 1, senderId: 1, text: 1 } as const;

/**
 * One private, guild or group message and nothing around it (#249, #1964). It
 * has no page staff can open: the report's own text holds the few beside it.
 */
async function messageItem(
	id: string,
	doc: MessageDoc | null
): Promise<ReportedItem | null> {
	if (!doc) {
		return null;
	}
	const people = await loadPeople([doc.senderId]);
	return {
		...UP,
		author: toAuthor(people, doc.senderId),
		createdAt: createdIsoOf(doc),
		href: null,
		id,
		staffKind: null,
		status: null,
		text: doc.text,
		title: null,
	};
}

/* --------------------------------- lookup --------------------------------- */

const READ: Record<ContentReportType, Read> = {
	comment: (id, actor) => socialItem("comment", id, actor),
	contract: contractItem,
	forum_comment: async (id, actor) => {
		const row = await orNull(getStaffReplyRow(id, actor));
		return row && forumItem("reply", row, row.thread.title);
	},
	forum_thread: async (id, actor) => {
		const row = await orNull(getStaffThread(id, actor));
		return row && forumItem("thread", row, row.title);
	},
	gallery_picture: pictureItem,
	group_message: async (id) =>
		messageItem(
			id,
			await GroupMessageModel.findById(id, MESSAGE_FIELDS).lean<MessageDoc>()
		),
	// A guestbook post opens on the same page, so its Report button says "post".
	post: async (id, actor) =>
		(await socialItem("post", id, actor)) ??
		(await socialItem("wall", id, actor)),
	private_message: async (id) =>
		messageItem(
			id,
			await PrivateMessageModel.findById(id, MESSAGE_FIELDS).lean<MessageDoc>()
		),
	profile_comment: (id, actor) => socialItem("wall", id, actor),
	profile_look: lookItem,
	profile_theme: themeItem,
	trade_offer: tradeItem,
	trade_post: tradePostItem,
	trade_rating: ratingItem,
};

type OldRow = { _id: ObjectIdType } | null;

/** Reports copied from the old site name the content by its old number. */
const BY_OLD_NUMBER: Partial<
	Record<ContentReportType, (old: number) => Promise<OldRow>>
> = {
	comment: (old) =>
		ReplyModel.findOne({ legacyCommentId: old }, "_id").lean<OldRow>().exec(),
	forum_comment: (old) =>
		ForumCommentModel.findOne({ legacyId: old }, "_id").lean<OldRow>().exec(),
	forum_thread: (old) =>
		ForumThreadModel.findOne({ legacyId: old }, "_id").lean<OldRow>().exec(),
	post: (old) =>
		PostModel.findOne({ legacyId: old }, "_id", WITH_GUILD_ONLY)
			.lean<OldRow>()
			.exec(),
	profile_comment: (old) =>
		GuestbookPostModel.findOne({ legacyWallId: old }, "_id")
			.lean<OldRow>()
			.exec(),
};

async function currentId(
	type: ContentReportType,
	id: string
): Promise<string | null> {
	// A design is reported by its owner's SteamID, a picture by set and key.
	if (
		type === "profile_look" ||
		type === "gallery_picture" ||
		isObjectIdString(id)
	) {
		return id;
	}
	const old = Number(id);
	const found = Number.isSafeInteger(old)
		? await BY_OLD_NUMBER[type]?.(old)
		: null;
	return found ? String(found._id) : null;
}

/** A guestbook post is reported as a post or as a profile comment. */
const GUESTBOOK_TYPES: readonly ContentReportType[] = [
	"post",
	"profile_comment",
];

/** Open reports about the same content, without this one. */
async function countOthers(
	number: number,
	type: ContentReportType,
	ids: { current: string | null; reported: string }
): Promise<number> {
	const { current, reported } = ids;
	const types = GUESTBOOK_TYPES.includes(type) ? GUESTBOOK_TYPES : [type];
	return await PlayerReportModel.countDocuments({
		$or: [
			{ "ref.id": reported, "ref.type": type },
			...(current
				? types.map((t) => ({ "ref.id": current, "ref.type": t }))
				: []),
		],
		number: { $ne: number },
		status: { $ne: TICKET_STATUS.closed },
	});
}

/** The content a report is about; null when it is about something else. */
export async function reportedContent(
	number: number,
	about: { id: string; type: string } | null,
	actor: StaffModerator
): Promise<ReportedContent | null> {
	const type = CONTENT_REPORT_TYPES.find((t) => t === about?.type);
	if (!(about && type)) {
		return null;
	}
	const current = await currentId(type, about.id);
	const [item, otherOpenReports] = await Promise.all([
		current ? READ[type](current, actor) : null,
		countOthers(number, type, { current, reported: about.id }),
	]);
	return { item: item && (await withLastEdit(item)), otherOpenReports, type };
}
