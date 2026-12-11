// One-off notices at stage boundaries. Each is claimed on the event
// (`notices.<key>`) in the same transaction as its notifications, so a job
// that runs twice, or late, sends it once or not at all.
import { SANTA_BAN_YEARS } from "@hype/contracts/secret-santa";
import {
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type {
	EntryDoc,
	EventDoc,
	ParcelDoc,
	SantaNotice,
	Session,
} from "./common";
import { santaNotify, utcLabel } from "./common";

const HOUR_MS = 3_600_000;
/** "2 days left to wrap your gift". */
export const WRAP_REMINDER_MS = 48 * HOUR_MS;
/** Last call for players who signed up and have not confirmed. */
export const CONFIRM_REMINDER_MS = 6 * HOUR_MS;

export type NoticeKey = "confirm" | "confirmReminder" | "wrapReminder" | "open";

/**
 * Send a notice once. `from`..`until` is the window in which it still makes
 * sense; a run after `until` only marks it as handled.
 */
async function sendOnce(
	event: EventDoc,
	key: NoticeKey,
	now: Date,
	window: { from: Date; until: Date },
	build: (session: Session) => Promise<SantaNotice[]>
): Promise<number> {
	if (
		event.status !== "active" ||
		event.notices?.[key] ||
		now.getTime() < window.from.getTime()
	) {
		return 0;
	}
	return await withTransaction(async (session) => {
		const claimed = await SecretSantaEventModel.updateOne(
			{
				_id: event._id,
				[`notices.${key}`]: { $exists: false },
				status: "active",
			},
			{ $set: { [`notices.${key}`]: now } },
			{ session }
		);
		if (
			claimed.modifiedCount !== 1 ||
			now.getTime() >= window.until.getTime()
		) {
			return 0;
		}
		const notices = await build(session);
		await santaNotify(notices, session);
		return notices.length;
	});
}

const entriesIn = (
	event: EventDoc,
	state: EntryDoc["state"],
	session: Session
) =>
	SecretSantaEntryModel.find(
		{ eventId: event._id, state },
		{ userId: 1 },
		{ session }
	).lean<Pick<EntryDoc, "userId">[]>();

/** Sign-ups closed: "Confirm by …" to everyone who signed up. */
export const noticeConfirmOpen = (event: EventDoc, now: Date) =>
	sendOnce(
		event,
		"confirm",
		now,
		{ from: event.signupClosesAt, until: event.confirmClosesAt },
		async (session) =>
			(await entriesIn(event, "joined", session)).map((e) => ({
				message: `Sign-ups are closed. Open the Secret Santa page and press "I'm in" before ${utcLabel(event.confirmClosesAt)}, or you will not be matched.`,
				recipientId: e.userId,
				title: "Secret Santa: confirm you are in",
				type: "santa.confirm",
			}))
	);

/** Six hours before confirmation closes: the players who have not confirmed. */
export const noticeConfirmReminder = (event: EventDoc, now: Date) =>
	sendOnce(
		event,
		"confirmReminder",
		now,
		{
			from: new Date(event.confirmClosesAt.getTime() - CONFIRM_REMINDER_MS),
			until: event.confirmClosesAt,
		},
		async (session) =>
			(await entriesIn(event, "joined", session)).map((e) => ({
				message: `Last call: confirm you are in before ${utcLabel(event.confirmClosesAt)}. Players who do not confirm are not matched.`,
				recipientId: e.userId,
				title: "Secret Santa: confirmation closes soon",
				type: "santa.confirm_reminder",
			}))
	);

/** Two days before gift submissions close: matched players with no parcel. */
export const noticeWrapReminder = (event: EventDoc, now: Date) =>
	sendOnce(
		event,
		"wrapReminder",
		now,
		{
			from: new Date(event.giftDeadlineAt.getTime() - WRAP_REMINDER_MS),
			until: event.giftDeadlineAt,
		},
		async (session) => {
			// Sequential: operations on one transaction session must not overlap.
			const matched = await entriesIn(event, "matched", session);
			const wrapped = await SecretSantaParcelModel.find(
				{ eventId: event._id, state: "wrapped" },
				{ santaId: 1 },
				{ session }
			).lean<Pick<ParcelDoc, "santaId">[]>();
			const gave = new Set(wrapped.map((p) => String(p.santaId)));
			return matched
				.filter((e) => !gave.has(String(e.userId)))
				.map((e) => ({
					message: `2 days left to wrap your gift. Gift submissions close ${utcLabel(event.giftDeadlineAt)}. A matched player who gives nothing receives nothing and sits out Secret Santa for ${SANTA_BAN_YEARS} years.`,
					recipientId: e.userId,
					title: "Secret Santa: wrap your gift",
					type: "santa.wrap_reminder",
				}));
		}
	);

/** Opening day: everyone with a parcel waiting. */
export const noticeOpen = (event: EventDoc, now: Date) =>
	event.relinkedAt
		? sendOnce(
				event,
				"open",
				now,
				{ from: event.opensAt, until: event.deliverAt },
				async (session) =>
					(
						await SecretSantaParcelModel.find(
							{ eventId: event._id, state: "wrapped" },
							{ recipientId: 1 },
							{ session }
						).lean<Pick<ParcelDoc, "recipientId">[]>()
					).map((p) => ({
						message:
							"Your gift is ready to open. Untie it on the Secret Santa page to see what is inside and who sent it.",
						recipientId: p.recipientId,
						title: "Secret Santa: your gift is ready to open",
						type: "santa.ready",
					}))
			)
		: Promise.resolve(0);
