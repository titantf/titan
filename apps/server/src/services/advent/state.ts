// `GET /api/advent`: the calendar as one viewer sees it. Read only.
//
// The reward of a door is put in the answer only when the viewer has opened
// that door, and then it is what the claim row says was paid. The calendar's
// own `reward` fields are never copied into this answer, so what a shut door
// holds cannot leak (advent.test.ts checks the serialized response).
import type {
	AdventCalendarView,
	AdventDoor,
	AdventState,
	AdventViewer,
} from "@hype/contracts/advent";
import {
	ADVENT_PLAY_SECONDS,
	ADVENT_TOTAL_PLAY_SECONDS,
} from "@hype/contracts/advent-rules";
import { AdventClaimModel } from "@hype/db";

import { getActiveBan } from "../core/bans";
import { type CalendarDoc, currentCalendar } from "./calendar";
import { playedOn, totalPlaySeconds } from "./playtime";
import {
	baseDoorState,
	calendarPhase,
	firstDate,
	lastDate,
	lastDoor,
	nextDoorAt,
	type PartLike,
	snowOpen,
	snowStanding,
	snowWindow,
	sortedDoors,
	streakOf,
	utcDayKey,
} from "./rules";
import { rewardViewer } from "./views";

/** Who is looking: the Better Auth user id and the profile's SteamID64. */
export interface AdventViewerRef {
	steamId: string;
	userId: string;
}

export interface ClaimRow {
	day: number;
	kind: "door" | "snowed" | "keepsake";
	openedAt: Date;
	paid: PartLike[];
	reduced?: boolean;
}

interface ViewerContext {
	banned: boolean;
	claims: Map<number, ClaimRow>;
	playedToday: number;
	snowAllowance: number;
	snowNext: number | null;
	total: number;
}

async function loadViewer(
	cal: CalendarDoc,
	viewer: AdventViewerRef,
	now: Date
): Promise<ViewerContext> {
	const today = utcDayKey(now);
	const snow = snowWindow(cal);
	const digging = snowOpen(snow, calendarPhase(cal, now), today);
	const days = digging && snow ? [today, ...snow.days] : [today];
	const [rows, played, total, ban] = await Promise.all([
		AdventClaimModel.find(
			{ userId: viewer.userId, year: cal.year },
			{ day: 1, kind: 1, openedAt: 1, paid: 1, reduced: 1 }
		).lean<ClaimRow[]>(),
		playedOn(viewer.steamId, days),
		totalPlaySeconds(viewer.steamId),
		getActiveBan(viewer.steamId, now),
	]);
	const claims = new Map(rows.map((row) => [row.day, row]));
	const standing =
		digging && snow
			? snowStanding({
					opened: rows.filter((r) => r.kind === "snowed").length,
					played,
					snow,
					today,
				})
			: { allowance: 0, next: null };
	return {
		banned: ban !== null,
		claims,
		playedToday: played.get(today) ?? 0,
		snowAllowance: standing.allowance,
		snowNext: standing.next,
		total,
	};
}

/** The streak as the page shows it: up to the last door whose day is over. */
function viewerStreak(
	cal: CalendarDoc,
	ctx: ViewerContext,
	now: Date
): AdventViewer["streak"] {
	const days = [...ctx.claims.values()]
		.filter((c) => c.kind === "door")
		.map((c) => c.day);
	const today = utcDayKey(now);
	const doors = sortedDoors(cal);
	// Today's door still counts as "not missed" until its day ends.
	const over = doors.filter((d) => d.date < today).map((d) => d.day);
	const todayDoor = doors.find((d) => d.date === today);
	let upTo = over.at(-1) ?? 0;
	if (todayDoor && ctx.claims.has(todayDoor.day)) {
		upTo = todayDoor.day;
	}
	return streakOf(days, upTo);
}

/** The calendar and viewer blocks for one calendar. */
export async function buildState(
	cal: CalendarDoc,
	viewer: AdventViewerRef | null,
	now: Date
): Promise<AdventState> {
	const phase = calendarPhase(cal, now);
	if (phase === "closed") {
		return { calendar: null, viewer: null };
	}
	const today = utcDayKey(now);
	const snow = snowWindow(cal);
	const ctx = viewer ? await loadViewer(cal, viewer, now) : null;
	const claimed = ctx ? [...ctx.claims.values()] : [];
	const view = await rewardViewer(claimed.map((c) => c.paid));

	const doors: AdventDoor[] = sortedDoors(cal).map((door) => {
		const claim = ctx?.claims.get(door.day);
		if (claim) {
			return {
				date: door.date,
				day: door.day,
				flavour: door.flavour || null,
				openedAt: claim.openedAt.toISOString(),
				reduced: Boolean(claim.reduced),
				reward: view(claim.paid),
				snowReady: false,
				state: "opened",
			};
		}
		const base = baseDoorState(cal, door, now);
		const canAct = ctx !== null && !ctx.banned;
		const ready =
			base === "today" &&
			canAct &&
			(ctx?.playedToday ?? 0) >= ADVENT_PLAY_SECONDS;
		return {
			date: door.date,
			day: door.day,
			flavour: null,
			openedAt: null,
			reduced: false,
			reward: null,
			snowReady: base === "snowed" && canAct && ctx?.snowNext === door.day,
			state: ready ? "ready" : base,
		};
	});

	const todayDoor =
		phase === "open"
			? (sortedDoors(cal).find((d) => d.date === today)?.day ?? null)
			: null;
	const next = phase === "keepsake" ? null : nextDoorAt(cal, now);
	const calendar: AdventCalendarView = {
		closesAt: cal.closesAt.toISOString(),
		doors,
		firstDate: firstDate(cal),
		lastDate: lastDate(cal),
		lastDoorPlusMonths: (lastDoor(cal)?.reward ?? []).reduce(
			(sum, part) => sum + (part.kind === "plus" ? (part.amount ?? 0) : 0),
			0
		),
		liveAt: cal.liveAt.toISOString(),
		nextDoorAt: next ? next.toISOString() : null,
		phase,
		snow: snow
			? {
					doors: snow.doors.length,
					lastDate: snow.lastDate,
					open: snowOpen(snow, phase, today),
				}
			: null,
		streakKeepsake: (cal.streakReward?.length ?? 0) > 0,
		today: todayDoor,
		todayDate: today,
		year: cal.year,
	};
	if (!ctx) {
		return { calendar, viewer: null };
	}
	const keepsake = ctx.claims.get(0);
	return {
		calendar,
		viewer: {
			banned: ctx.banned,
			fullRewards: ctx.total >= ADVENT_TOTAL_PLAY_SECONDS,
			keepsake: keepsake ? view(keepsake.paid) : null,
			opened: claimed.filter((c) => c.kind !== "keepsake").length,
			playedTodaySeconds: ctx.playedToday,
			snowAllowance: ctx.snowAllowance,
			streak: viewerStreak(cal, ctx, now),
			totalPlaySeconds: ctx.total,
		},
	};
}

/** `GET /api/advent` for a viewer (null = signed out). */
export async function getAdventState(
	viewer: AdventViewerRef | null,
	now = new Date()
): Promise<AdventState> {
	const cal = await currentCalendar(now);
	if (!cal) {
		return { calendar: null, viewer: null };
	}
	return await buildState(cal, viewer, now);
}
