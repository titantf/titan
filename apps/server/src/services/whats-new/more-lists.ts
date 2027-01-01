// What is new for everybody in the Battle Passes, the arcade, the events and
// the updates (#1559): the same kind of lists as ./lists.ts.
import { sleighSeason } from "@hype/contracts/sleigh-season";
import {
	CampaignModel,
	EventModel,
	GiveawayModel,
	LotteryModel,
	type mongoose,
	UpdateEntryModel,
} from "@hype/db";

import { VISIBLE } from "../events/access";
import { DAY_MS, effectiveEnd } from "../events/schedule";
import { LISTED } from "../updates/places";
import { list, type NewItem, oldestNews } from "./lists";

type Id = mongoose.Types.ObjectId;

/** An event is news from this long before it starts, not a year ahead. */
const EVENT_AHEAD_MS = 6 * DAY_MS;

/** When each arcade game opened, by its page: add a line when a game opens. */
const ARCADE_GAMES: readonly NewItem[] = [
	{ at: new Date("2026-12-25T00:00:00.000Z"), id: "/arcade/daily" },
	{ at: new Date("2026-12-17T00:00:00.000Z"), id: "/arcade/fortune" },
];

/** The day Smissmas Sleigh Run was first flown: its first December began late. */
const FIRST_FLIGHT = new Date("2026-12-25T00:00:00.000Z");

/** The Christmas game is new every December, on the day it opens. */
export function sleighOpening(now: Date): NewItem[] {
	const { open, opensAt } = sleighSeason(now);
	return open
		? [
				{
					at: opensAt > FIRST_FLIGHT ? opensAt : FIRST_FLIGHT,
					id: "/arcade/sleigh",
				},
			]
		: [];
}

/**
 * Passes that opened and still run. Their rewards are paid when a tier is
 * reached, so there is never one to claim.
 */
export const newBattlepasses = list("battlepass", async (now) => {
	const rows = await CampaignModel.find(
		{
			enabled: true,
			endsAt: { $gt: now },
			startsAt: { $gt: oldestNews(now), $lte: now },
		},
		{ startsAt: 1 }
	).lean<{ _id: Id; startsAt: Date }[]>();
	return rows.map((row) => ({ at: row.startsAt, id: String(row._id) }));
});

/** Games that opened, and the lottery round that is on. */
export const newInArcade = list("arcade", async (now) => {
	const games = [...ARCADE_GAMES, ...sleighOpening(now)];
	const round = await LotteryModel.findOne(
		{ status: "open" },
		{ startedAt: 1 }
	).lean<{ startedAt?: Date | null } | null>();
	return round?.startedAt
		? [...games, { at: round.startedAt, id: "/arcade/lottery" }]
		: games;
});

/** Giveaways a player can still join. */
export const newGiveaways = list("giveaways", async (now) => {
	const rows = await GiveawayModel.find(
		{
			endsAt: { $gt: now },
			startedAt: { $gt: oldestNews(now), $lte: now },
			status: "active",
		},
		{ hostId: 1, startedAt: 1 }
	).lean<{ _id: Id; hostId: Id; startedAt: Date }[]>();
	return rows.map((row) => ({
		at: row.startedAt,
		by: String(row.hostId),
		id: String(row._id),
	}));
});

interface EventRow {
	_id: Id;
	createdAt: Date;
	endAt?: Date | null;
	hostId?: Id | null;
	repeatEnd?: Date | null;
	reviewedAt?: Date | null;
	startAt: Date;
}

/** Events on now or in the next days. A series is one event, not one a week. */
export const newEvents = list("events", async (now) => {
	const rows = await EventModel.find(
		{
			...VISIBLE,
			parentId: null,
			startAt: {
				$gt: oldestNews(now),
				$lte: new Date(now.getTime() + EVENT_AHEAD_MS),
			},
		},
		{
			createdAt: 1,
			endAt: 1,
			hostId: 1,
			repeatEnd: 1,
			reviewedAt: 1,
			startAt: 1,
		}
	).lean<EventRow[]>();
	return rows
		.filter(
			(row) =>
				effectiveEnd(row) > now || Boolean(row.repeatEnd && row.repeatEnd > now)
		)
		.map((row) => {
			// Approved is when players first see it.
			const listed = row.reviewedAt ?? row.createdAt;
			const near = new Date(row.startAt.getTime() - EVENT_AHEAD_MS);
			return {
				at: listed > near ? listed : near,
				by: row.hostId ? String(row.hostId) : undefined,
				id: String(row._id),
			};
		});
});

/**
 * The entries of the Updates page (#6474). Blog posts and events have pages of
 * their own, and the Events counter has the events. An update staff show only
 * in game is left out as well. An entry written up later is new from the day it
 * came to the page. One moved here from an older list (#1962) is not new:
 * players could read it there.
 */
export const newUpdates = list("updates", async (now) => {
	const rows = await UpdateEntryModel.find(
		{
			date: { $gt: oldestNews(now), $lte: now },
			hidden: { $ne: true },
			movedAt: null,
			...LISTED,
			type: { $ne: "event" },
		},
		{ createdAt: 1, date: 1 }
	).lean<{ _id: Id; createdAt?: Date; date: Date }[]>();
	return rows.map(({ _id, createdAt, date }) => ({
		at: createdAt && createdAt > date ? createdAt : date,
		id: String(_id),
	}));
});
