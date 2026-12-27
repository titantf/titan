// Event dates (#872): every running thing with an end date, on one admin page,
// so moving an end is a staff edit, not a code change. Each kind keeps its own
// rules; this file lists them and routes an edit to the right store.
//
// - Legends hunt: services/legends/roster.ts `setHuntEnd` (settles at the end).
// - Season: services/progression/seasons/end.ts `setSeasonEnd` (freezes and
//   pays at the end; the next season starts where it ends).
// - Calendar event: this occurrence only. Editing the series on /admin/events
//   rebuilds every occurrence from the series' own times.
// - Challenge pack: its `expiresAt` (challenges close then).
// - Advent calendar: its `closesAt` (the keepsake wall comes down then).
import {
	EVENT_DATE_MAX_AHEAD_DAYS,
	type EventDate,
	type EventDatePatch,
} from "@hype/contracts/event-dates";
import {
	AdventCalendarModel,
	ChallengeSetModel,
	EventModel,
	LegendHuntModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { HttpError } from "../../lib/errors";
import { refreshPlayers, syncEventPack } from "../events/campaign-dates";
import { setHuntEnd } from "../legends/roster";
import { setSeasonEnd } from "../progression/seasons/end";
import { seasonAtTime } from "../progression/seasons/seasons";
import { logStaffAction, type StaffActor } from "./logs";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

const invalid = (message: string) =>
	new HttpError(400, "EVENT_DATE_INVALID", message);
const notFound = () =>
	new HttpError(
		404,
		"EVENT_DATE_NOT_FOUND",
		"Nothing with that end is running"
	);

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

async function huntRow(now: Date): Promise<EventDate | null> {
	const hunt = await LegendHuntModel.findOne(
		{},
		{ endsAt: 1, launchAt: 1, season: 1, settledAt: 1 }
	)
		.sort({ season: -1 })
		.lean<{
			endsAt: Date;
			launchAt: Date;
			season: number;
			settledAt?: Date | null;
		}>();
	if (!hunt) {
		return null;
	}
	let locked: string | null = null;
	if (hunt.settledAt) {
		locked = "Settled";
	} else if (now >= hunt.endsAt) {
		locked = "Ended, settling";
	}
	return {
		endsAt: hunt.endsAt.toISOString(),
		href: "/return-of-the-legends",
		key: "legends-hunt",
		kind: "legendsHunt",
		label: `Defeat the 7 Legends (Season ${hunt.season})`,
		locked,
		note: "Legends still standing escape and the crest and loot settle at the end.",
		startsAt: hunt.launchAt.toISOString(),
	};
}

async function seasonRow(now: Date): Promise<EventDate | null> {
	const season = await seasonAtTime(now);
	if (!season) {
		return null;
	}
	return {
		endsAt: season.endsAt.toISOString(),
		href: "/admin/progression",
		key: "season",
		kind: "season",
		label: season.name,
		locked: null,
		note: "The season board freezes and pays at the end; the next season starts then.",
		startsAt: season.startsAt.toISOString(),
	};
}

async function eventRows(now: Date): Promise<EventDate[]> {
	const events = await EventModel.find(
		{
			deleted: false,
			endAt: { $gt: now },
			pending: { $ne: true },
			startAt: { $lte: now },
		},
		{ endAt: 1, parentId: 1, startAt: 1, title: 1 }
	)
		.sort({ endAt: 1 })
		.limit(50)
		.lean<
			{
				_id: Id;
				endAt: Date;
				parentId?: Id | null;
				startAt: Date;
				title: string;
			}[]
		>();
	return events.map((e) => ({
		endsAt: e.endAt.toISOString(),
		href: "/admin/events",
		key: `event:${e._id.toString()}`,
		kind: "event",
		label: e.title,
		locked: null,
		note: e.parentId
			? "Moves this year's occurrence only. Editing the series on the Events page resets it to the series' times."
			: "Its boosts stop at the end.",
		startsAt: e.startAt.toISOString(),
	}));
}

async function challengeSetRows(now: Date): Promise<EventDate[]> {
	const sets = await ChallengeSetModel.find(
		{
			enabled: true,
			// The campaign of an event has the event's dates: move the event.
			eventId: null,
			expiresAt: { $gt: now },
			// So does a round of a tournament (#108).
			tournamentId: null,
			unlockAt: { $lte: now },
		},
		{ expiresAt: 1, name: 1, unlockAt: 1 }
	)
		.sort({ expiresAt: 1 })
		.limit(50)
		.lean<{ _id: Id; expiresAt: Date; name: string; unlockAt: Date }[]>();
	return sets.map((s) => ({
		endsAt: s.expiresAt.toISOString(),
		href: "/admin/campaigns",
		key: `challenge-set:${s._id.toString()}`,
		kind: "challengeSet",
		label: `${s.name} (campaign contract)`,
		locked: null,
		note: "Its goals close at the end.",
		startsAt: s.unlockAt.toISOString(),
	}));
}

async function adventRows(now: Date): Promise<EventDate[]> {
	const calendars = await AdventCalendarModel.find(
		{ closesAt: { $gt: now } },
		{ closesAt: 1, liveAt: 1, year: 1 }
	)
		.sort({ year: 1 })
		.lean<{ closesAt: Date; liveAt: Date; year: number }[]>();
	return calendars.map((a) => ({
		endsAt: a.closesAt.toISOString(),
		href: "/advent",
		key: `advent:${a.year}`,
		kind: "advent",
		label: `Advent Calendar ${a.year}`,
		locked: null,
		note: "The keepsake wall comes down at the end. Doors keep their own days.",
		startsAt: iso(a.liveAt),
	}));
}

/** Everything running at `now` that has an end, soonest end first. */
export async function listEventDates(
	now: Date = new Date()
): Promise<EventDate[]> {
	const [hunt, season, events, sets, advent] = await Promise.all([
		huntRow(now),
		seasonRow(now),
		eventRows(now),
		challengeSetRows(now),
		adventRows(now),
	]);
	const rows = [hunt, season, ...events, ...sets, ...advent].filter(
		(r): r is EventDate => r !== null
	);
	return rows.sort((a, b) => a.endsAt.localeCompare(b.endsAt));
}

/** Guard shared by every kind: a real instant, in the future, not absurdly far. */
function checkEnd(endsAt: Date, now: Date, startsAt?: Date | null) {
	if (Number.isNaN(endsAt.getTime())) {
		throw invalid("The new end is not a date");
	}
	if (endsAt <= now) {
		throw invalid("The new end must be in the future");
	}
	if (startsAt && endsAt <= startsAt) {
		throw invalid("The new end must be after the start");
	}
	if (endsAt.getTime() - now.getTime() > EVENT_DATE_MAX_AHEAD_DAYS * DAY_MS) {
		throw invalid(
			`The new end must be within ${EVENT_DATE_MAX_AHEAD_DAYS} days from now`
		);
	}
}

const OBJECT_ID = /^[a-f0-9]{24}$/u;

function idOf(raw: string): string {
	if (!OBJECT_ID.test(raw)) {
		throw notFound();
	}
	return raw;
}

/** Move one end date. Returns the old and new end (the staff log has both). */
export async function setEventDate(
	actor: StaffActor,
	key: string,
	{ endsAt: raw, reason }: EventDatePatch,
	now: Date = new Date()
): Promise<{ from: string; key: string; to: string }> {
	const endsAt = new Date(raw);
	checkEnd(endsAt, now);
	const why = reason.trim();

	if (key === "legends-hunt") {
		const { from, to } = await setHuntEnd(actor, endsAt, why, now);
		return { from: from.toISOString(), key, to: to.toISOString() };
	}
	if (key === "season") {
		const season = await seasonAtTime(now);
		if (!season) {
			throw notFound();
		}
		const from = season.endsAt;
		await setSeasonEnd(season.number, endsAt, actor, why, now);
		return { from: from.toISOString(), key, to: endsAt.toISOString() };
	}

	const [kind, rest = ""] = key.split(":");
	return await withTransaction(async (session) => {
		if (kind === "event") {
			const event = await EventModel.findOne(
				{ _id: idOf(rest), deleted: false },
				{ endAt: 1, parentId: 1, startAt: 1, title: 1 }
			)
				.session(session)
				.lean<{
					_id: Id;
					endAt?: Date | null;
					parentId?: Id | null;
					startAt: Date;
					title: string;
				}>();
			if (!event?.endAt || event.endAt <= now) {
				throw notFound();
			}
			checkEnd(endsAt, now, event.startAt);
			await EventModel.updateOne(
				{ _id: rest },
				{ $set: { endAt: endsAt } },
				{ session }
			);
			await syncEventPack(event.parentId ?? event._id, { now, session });
			await logStaffAction(
				actor,
				`moved the end of the event "${event.title}" from ${event.endAt.toISOString()} to ${endsAt.toISOString()}. Reason: ${why}`,
				{ session }
			);
			return { from: event.endAt.toISOString(), key, to: endsAt.toISOString() };
		}
		if (kind === "challenge-set") {
			const set = await ChallengeSetModel.findOne(
				{ _id: idOf(rest), eventId: null, tournamentId: null },
				{ expiresAt: 1, name: 1, unlockAt: 1 }
			)
				.session(session)
				.lean<{
					_id: Id;
					expiresAt?: Date | null;
					name: string;
					unlockAt: Date;
				}>();
			if (!set?.expiresAt || set.expiresAt <= now) {
				throw notFound();
			}
			checkEnd(endsAt, now, set.unlockAt);
			await ChallengeSetModel.updateOne(
				{ _id: rest },
				{ $set: { expiresAt: endsAt } },
				{ session }
			);
			// The game stops counting at the end it was sent.
			await refreshPlayers(set._id, now, session);
			await logStaffAction(
				actor,
				`moved the end of the challenge pack "${set.name}" from ${set.expiresAt.toISOString()} to ${endsAt.toISOString()}. Reason: ${why}`,
				{ session }
			);
			return {
				from: set.expiresAt.toISOString(),
				key,
				to: endsAt.toISOString(),
			};
		}
		if (kind === "advent") {
			const year = Number(rest);
			const calendar = await AdventCalendarModel.findOne(
				{ year },
				{ closesAt: 1, liveAt: 1 }
			)
				.session(session)
				.lean<{ closesAt: Date; liveAt: Date }>();
			if (!calendar || calendar.closesAt <= now) {
				throw notFound();
			}
			checkEnd(endsAt, now, calendar.liveAt);
			await AdventCalendarModel.updateOne(
				{ year },
				{ $set: { closesAt: endsAt } },
				{ session }
			);
			await logStaffAction(
				actor,
				`moved the close of the ${year} Advent Calendar from ${calendar.closesAt.toISOString()} to ${endsAt.toISOString()}. Reason: ${why}`,
				{ session }
			);
			return {
				from: calendar.closesAt.toISOString(),
				key,
				to: endsAt.toISOString(),
			};
		}
		throw notFound();
	});
}
