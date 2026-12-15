// Anonymous chat: one private thread per Santa and recipient. The recipient
// never gets the Santa's id, name or avatar from here: messages carry only
// which side wrote them, and the counterpart label is "Your Secret Santa"
// until the recipient has opened that Santa's parcel.

import {
	SANTA_CHAT_MAX,
	type SantaMessage,
	type SantaThreadRef,
	type SantaThreadRole,
	type SantaThreadView,
} from "@hype/contracts/secret-santa";
import type { SantaStaffThread } from "@hype/contracts/secret-santa-staff";
import {
	SecretSantaEventModel,
	SecretSantaMessageModel,
	SecretSantaParcelModel,
	SecretSantaThreadModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

import { cleanNote } from "../../lib/sanitize";
import { loadProfileCards } from "../core/user-cards";
import { SITE_URL } from "../support/constants";
import { alertStaff, DISCORD_COLORS } from "../support/discord";
import { openTicket } from "../support/tickets";
import {
	type EventDoc,
	type Id,
	type ObjectId,
	SANTA_PATH,
	type SantaActor,
	SantaError,
	sameId,
	santaNotify,
	type ThreadDoc,
} from "./common";

export const SECRET_SANTA_LABEL = "Your Secret Santa";
/** One "new message" notification per side and thread in this window. */
const NOTIFY_EVERY_MS = 10 * 60_000;
const PAGE = 100;

interface MessageDoc {
	_id: ObjectId;
	authorId: ObjectId;
	createdAt: Date;
	from: SantaThreadRole;
	text: string;
}

const roleOf = (thread: ThreadDoc, userId: Id): SantaThreadRole | null => {
	if (sameId(thread.santaId, userId)) {
		return "santa";
	}
	return sameId(thread.recipientId, userId) ? "recipient" : null;
};

const isClosed = (thread: ThreadDoc, event: EventDoc, now: Date): boolean =>
	Boolean(thread.closedAt) ||
	event.status === "cancelled" ||
	now.getTime() >= event.deliverAt.getTime();

/**
 * Refs of every thread the viewer is in. `revealed` holds the Santa ids whose
 * parcel the viewer has opened: only those threads show the Santa's name.
 */
export async function threadRefs(
	event: EventDoc,
	userId: Id,
	revealed: ReadonlySet<string>,
	now: Date
): Promise<SantaThreadRef[]> {
	const threads = await SecretSantaThreadModel.find({
		$or: [{ recipientId: userId }, { santaId: userId }],
		eventId: event._id,
	})
		.sort({ _id: 1 })
		.lean<ThreadDoc[]>();
	const named = threads.flatMap((t) => {
		if (sameId(t.santaId, userId)) {
			return [t.recipientId];
		}
		return revealed.has(String(t.santaId)) ? [t.santaId] : [];
	});
	const cards = await loadProfileCards(named);
	return threads.map((t) => {
		const role = roleOf(t, userId) as SantaThreadRole;
		const other = role === "santa" ? t.recipientId : t.santaId;
		const known = role === "santa" || revealed.has(String(t.santaId));
		return {
			closed: isClosed(t, event, now),
			counterpart: known
				? cards.get(String(other))?.name || "A player"
				: SECRET_SANTA_LABEL,
			id: String(t._id),
			role,
		};
	});
}

async function memberThread(actor: SantaActor, threadId: string) {
	const thread =
		await SecretSantaThreadModel.findById(threadId).lean<ThreadDoc>();
	const role = thread ? roleOf(thread, actor.userId) : null;
	const event = thread
		? await SecretSantaEventModel.findById(thread.eventId).lean<EventDoc>()
		: null;
	if (!(thread && role && event)) {
		// Same answer for a thread that does not exist and one that is not yours.
		throw new SantaError(404, "THREAD_NOT_FOUND", "Chat not found.");
	}
	return { event, role, thread };
}

const toMessage = (m: MessageDoc, userId: Id): SantaMessage => ({
	createdAt: createdIsoOf(m),
	from: m.from,
	id: String(m._id),
	mine: sameId(m.authorId, userId),
	text: m.text,
});

/** A thread's messages: the last 100, or those newer than `after` (polling). */
export async function readThread(
	actor: SantaActor,
	threadId: string,
	after: string | undefined,
	now: Date
): Promise<SantaThreadView> {
	const { event, role, thread } = await memberThread(actor, threadId);
	const revealed =
		role === "recipient" &&
		Boolean(
			await SecretSantaParcelModel.exists({
				eventId: event._id,
				recipientId: actor.userId,
				santaId: thread.santaId,
				state: "opened",
			})
		);
	const other = role === "santa" ? thread.recipientId : thread.santaId;
	const known = role === "santa" || revealed;
	const name = known
		? (await loadProfileCards([other])).get(String(other))?.name || "A player"
		: SECRET_SANTA_LABEL;
	const rows = after
		? await SecretSantaMessageModel.find({
				_id: { $gt: after },
				threadId: thread._id,
			})
				.sort({ _id: 1 })
				.limit(PAGE)
				.lean<MessageDoc[]>()
		: (
				await SecretSantaMessageModel.find({ threadId: thread._id })
					.sort({ _id: -1 })
					.limit(PAGE)
					.lean<MessageDoc[]>()
			).reverse();
	return {
		closed: isClosed(thread, event, now),
		counterpart: name,
		id: String(thread._id),
		items: rows.map((m) => toMessage(m, actor.userId)),
		role,
	};
}

/** Post plain text to an open thread; the other side gets one notice per 10 minutes. */
export async function postMessage(
	actor: SantaActor,
	threadId: string,
	text: string,
	now: Date
): Promise<SantaMessage> {
	const { event, role, thread } = await memberThread(actor, threadId);
	if (isClosed(thread, event, now)) {
		throw new SantaError(
			409,
			"THREAD_CLOSED",
			"This chat is closed. You can still read it."
		);
	}
	const clean = cleanNote(text, SANTA_CHAT_MAX);
	if (!clean) {
		throw new SantaError(400, "EMPTY_MESSAGE", "Write a message first.");
	}
	const doc = await SecretSantaMessageModel.create({
		authorId: actor.userId,
		createdAt: now,
		from: role,
		text: clean,
		threadId: thread._id,
	});
	const field = role === "santa" ? "notifiedRecipientAt" : "notifiedSantaAt";
	const due = await SecretSantaThreadModel.updateOne(
		{
			_id: thread._id,
			$or: [
				{ [field]: null },
				{ [field]: { $lt: new Date(now.getTime() - NOTIFY_EVERY_MS) } },
			],
		},
		{ $set: { [field]: now } }
	);
	if (due.modifiedCount === 1) {
		await santaNotify([
			{
				message:
					role === "santa"
						? "Your Secret Santa sent you a message."
						: "The player you are giving to sent you a message.",
				recipientId: role === "santa" ? thread.recipientId : thread.santaId,
				title: "Secret Santa: new message",
				type: "santa.message",
			},
		]);
	}
	return toMessage(
		{
			_id: doc._id,
			authorId: doc.authorId,
			createdAt: now,
			from: role,
			text: clean,
		},
		actor.userId
	);
}

/**
 * Report a thread: opens a support ticket (the site's report flow) and lets
 * staff read the thread. One report per member. The ticket text names
 * nobody, because the reporter can read their own ticket.
 */
export async function reportThread(
	actor: SantaActor,
	threadId: string,
	reason: string,
	now: Date
): Promise<{ number: number }> {
	const { thread } = await memberThread(actor, threadId);
	const claimed = await SecretSantaThreadModel.updateOne(
		{ _id: thread._id, reportedBy: { $ne: actor.userId } },
		{ $addToSet: { reportedBy: actor.userId } }
	);
	if (claimed.modifiedCount !== 1) {
		throw new SantaError(
			409,
			"ALREADY_REPORTED",
			"You have already reported this chat. Staff will review it soon."
		);
	}
	await SecretSantaThreadModel.updateOne(
		{ _id: thread._id, reportedAt: null },
		{ $set: { reportedAt: now } }
	);
	const link = `${SITE_URL}${SANTA_PATH}?thread=${String(thread._id)}`;
	const ticket = await openTicket({
		actor,
		category: "Report Chat",
		message: `[Secret Santa chat (staff link)](${link})\n \n${reason}`,
		subject: "Secret Santa chat report",
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: reason,
		ticketNumber: ticket.number,
		title: `New Secret Santa Chat Report #${ticket.number}`,
	});
	return { number: ticket.number };
}

/** Staff view of a reported thread, with both names. */
export async function staffThread(threadId: string): Promise<SantaStaffThread> {
	const thread =
		await SecretSantaThreadModel.findById(threadId).lean<ThreadDoc>();
	if (!thread) {
		throw new SantaError(404, "THREAD_NOT_FOUND", "Chat not found.");
	}
	if (!thread.reportedAt) {
		throw new SantaError(
			403,
			"THREAD_NOT_REPORTED",
			"Staff can read a Secret Santa chat only after one of its members reported it."
		);
	}
	const [cards, rows] = await Promise.all([
		loadProfileCards([thread.santaId, thread.recipientId]),
		SecretSantaMessageModel.find({ threadId: thread._id })
			.sort({ _id: -1 })
			.limit(500)
			.lean<MessageDoc[]>(),
	]);
	const nameOf = (id: ObjectId) => cards.get(String(id))?.name || "A player";
	return {
		closed: Boolean(thread.closedAt),
		id: String(thread._id),
		items: rows.reverse().map((m) => ({
			author: nameOf(m.authorId),
			createdAt: createdIsoOf(m),
			from: m.from,
			id: String(m._id),
			text: m.text,
		})),
		recipient: nameOf(thread.recipientId),
		reportedAt: thread.reportedAt.toISOString(),
		santa: nameOf(thread.santaId),
	};
}
