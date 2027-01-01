// The network Overcharge Storms (#1973): plans each UTC day once, answers
// what is on and what comes, and carries out what staff change. Every change
// of the plan raises `changes` of the settings row in its transaction, so two
// at the same time run one after the other and the gap always holds.
import {
	DEFAULT_STORM_SETTINGS,
	STORM_LABEL,
	STORM_NOTICE_MINUTES,
	type StaffStorm,
	type StaffStorms,
	type Storm,
	type StormKind,
	type StormSettings,
	type StormSettingsSave,
	type StormState,
	type StormsAnswer,
	stormSettingsSchema,
} from "@hype/contracts/overcharge-storm";
import {
	type mongoose,
	NetworkStormDayModel,
	NetworkStormModel,
	NetworkStormSettingsModel,
	STORM_SETTINGS_KEY,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { STORMS_MAX, type StormsGameResponse } from "@hype/game-contract";

import { conflict, notFound } from "../../lib/errors";
import { nowText } from "../../lib/unseen-changes";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { mergeSettings } from "../commerce/settings-conflict";
import { hoursOfDay, readStormHours, type StormHours } from "./hours";
import {
	keepsGap,
	MINUTE_MS,
	planDay,
	type Span,
	STORM_DAY_MS,
	utcDay,
} from "./plan";

type Session = mongoose.ClientSession;

const NOTICE_MS = STORM_NOTICE_MINUTES * MINUTE_MS;
/** The admin page lists Storms this far back. */
const LISTED_BACK_MS = 7 * STORM_DAY_MS;
const LISTED_MAX = 200;

export interface StormDoc {
	byStaff: boolean;
	cancelledAt?: Date | null;
	day: string;
	endsAt: Date;
	kind: StormKind;
	noticedAt?: Date | null;
	startsAt: Date;
	stormId: string;
}

const toStorm = (doc: StormDoc): Storm => ({
	endsAt: doc.endsAt.toISOString(),
	id: doc.stormId,
	kind: doc.kind,
	startsAt: doc.startsAt.toISOString(),
});

export function stormState(doc: StormDoc, now: Date): StormState {
	if (doc.cancelledAt) {
		return "cancelled";
	}
	if (doc.endsAt <= now) {
		return "over";
	}
	return doc.startsAt <= now ? "running" : "upcoming";
}

const toStaffStorm = (doc: StormDoc, now: Date): StaffStorm => ({
	...toStorm(doc),
	byStaff: doc.byStaff,
	state: stormState(doc, now),
});

/* -------------------------------- settings -------------------------------- */

type StoredSettings = { [K in keyof StormSettings]?: StormSettings[K] | null };

const withDefaults = (row: StoredSettings | null): StormSettings => ({
	enabled: row?.enabled ?? DEFAULT_STORM_SETTINGS.enabled,
	gapMinutes: row?.gapMinutes ?? DEFAULT_STORM_SETTINGS.gapMinutes,
	minutes: row?.minutes ?? DEFAULT_STORM_SETTINGS.minutes,
	perDay: row?.perDay ?? DEFAULT_STORM_SETTINGS.perDay,
});

export async function readStormSettings(): Promise<StormSettings> {
	return withDefaults(
		await NetworkStormSettingsModel.findOne({
			key: STORM_SETTINGS_KEY,
		}).lean<StoredSettings>()
	);
}

/** Runs `fn` alone: any other change of the plan waits or runs again. */
async function changePlan<T>(
	fn: (settings: StormSettings, session: Session) => Promise<T>
): Promise<T> {
	// Outside the transaction, so two first changes do not both insert it.
	await NetworkStormSettingsModel.updateOne(
		{ key: STORM_SETTINGS_KEY },
		{ $setOnInsert: { changes: 0 } },
		{ upsert: true }
	);
	return await withTransaction(async (session) => {
		const row = await NetworkStormSettingsModel.findOneAndUpdate(
			{ key: STORM_SETTINGS_KEY },
			{ $inc: { changes: 1 } },
			{ returnDocument: "after", session }
		).lean<StoredSettings>();
		return await fn(withDefaults(row), session);
	});
}

/* ---------------------------------- plan ---------------------------------- */

const stormIdOf = (prefix: "ocs" | "staff", day: string, n: number): string =>
	`${prefix}-${day.replaceAll("-", "")}-${n}`;

/** The next free number of a day's ids. */
function nextNumber(prefix: "ocs" | "staff", day: string, rows: StormDoc[]) {
	const head = stormIdOf(prefix, day, 0).slice(0, -1);
	const used = rows
		.filter((row) => row.stormId.startsWith(head))
		.map((row) => Number(row.stormId.slice(head.length)));
	return Math.max(0, ...used) + 1;
}

const spanOf = (row: StormDoc): Span => ({
	end: row.endsAt.getTime(),
	start: row.startsAt.getTime(),
});

/** Storms of `day` and of the days next to it. */
function stormsAround(day: string, session: Session): Promise<StormDoc[]> {
	const at = Date.parse(day);
	return NetworkStormModel.find(
		{
			day: {
				$in: [utcDay(at - STORM_DAY_MS), day, utcDay(at + STORM_DAY_MS)],
			},
		},
		null,
		{ session }
	).lean<StormDoc[]>();
}

interface PlanInput {
	hours: StormHours;
	now: Date;
	random?: () => number;
}

/**
 * Plans `day`, unless it is planned. A day that began already gets the share
 * of its Storms that is left. Storms it has (told already, or called off by
 * staff) count.
 */
async function planOneDay(
	day: string,
	settings: StormSettings,
	{ hours, now, random }: PlanInput,
	session: Session
): Promise<number> {
	const planned = await NetworkStormDayModel.findOne({ day }, null, {
		session,
	}).lean();
	if (planned) {
		return 0;
	}
	await NetworkStormDayModel.create([{ day }], { session });
	const rows = await stormsAround(day, session);
	const mine = rows.filter((row) => row.day === day && !row.byStaff);
	const left = Math.min(
		1,
		(Date.parse(day) + STORM_DAY_MS - now.getTime()) / STORM_DAY_MS
	);
	const count = Math.min(
		settings.perDay - mine.length,
		Math.round(settings.perDay * left)
	);
	const spans = planDay({
		count: Math.max(0, count),
		day,
		gapMinutes: settings.gapMinutes,
		hours: hoursOfDay(hours, day),
		minutes: settings.minutes,
		notBefore: now.getTime() + NOTICE_MS + MINUTE_MS,
		placed: rows.filter((row) => !row.cancelledAt).map(spanOf),
		random,
	});
	if (spans.length === 0) {
		return 0;
	}
	const first = nextNumber("ocs", day, rows);
	await NetworkStormModel.insertMany(
		spans.map((span, i) => ({
			day,
			endsAt: new Date(span.end),
			startsAt: new Date(span.start),
			stormId: stormIdOf("ocs", day, first + i),
		})),
		{ session }
	);
	return spans.length;
}

const planDays = (now: Date): string[] => [
	utcDay(now),
	utcDay(now.getTime() + STORM_DAY_MS),
];

/** Plans today and tomorrow when they are not planned yet; how many Storms it added. */
export async function ensureStormPlan(
	now: Date = new Date(),
	random?: () => number
): Promise<number> {
	const days = planDays(now);
	const [settings, planned] = await Promise.all([
		readStormSettings(),
		NetworkStormDayModel.countDocuments({ day: { $in: days } }),
	]);
	if (!settings.enabled || planned === days.length) {
		return 0;
	}
	const hours = await readStormHours(now);
	return await changePlan(async (current, session) => {
		let added = 0;
		if (current.enabled) {
			for (const day of days) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction, tomorrow keeps the gap from today
				added += await planOneDay(
					day,
					current,
					{ hours, now, random },
					session
				);
			}
		}
		return added;
	});
}

/* --------------------------------- answers -------------------------------- */

/** Not over and not called off, up to a day ahead, soonest first. */
function openStorms(now: Date): Promise<StormDoc[]> {
	return NetworkStormModel.find({
		cancelledAt: null,
		endsAt: { $gt: now },
		startsAt: {
			$gt: new Date(now.getTime() - STORM_DAY_MS),
			$lte: new Date(now.getTime() + STORM_DAY_MS),
		},
	})
		.sort({ startsAt: 1 })
		.limit(STORMS_MAX)
		.lean<StormDoc[]>();
}

/** `GET /api/events/storms`. */
export async function stormsAnswer(
	now: Date = new Date()
): Promise<StormsAnswer> {
	const open = await openStorms(now);
	const active = open.find((doc) => doc.startsAt <= now);
	return {
		active: active ? toStorm(active) : null,
		now: now.toISOString(),
		upcoming: open.filter((doc) => doc.startsAt > now).map(toStorm),
	};
}

const unix = (at: Date) => Math.floor(at.getTime() / 1000);

/** `GET /api/game/v1/storms`: the same for every server. */
export async function gameStorms(
	now: Date = new Date()
): Promise<StormsGameResponse> {
	const open = await openStorms(now);
	return {
		now: unix(now),
		storms: open.map((doc) => ({
			endsAt: unix(doc.endsAt),
			id: doc.stormId,
			kind: doc.kind,
			startsAt: unix(doc.startsAt),
		})),
	};
}

/** `GET /api/admin/storms`. */
export async function staffStorms(
	now: Date = new Date()
): Promise<StaffStorms> {
	const [settings, hours, docs] = await Promise.all([
		readStormSettings(),
		readStormHours(now),
		NetworkStormModel.find({
			startsAt: { $gte: new Date(now.getTime() - LISTED_BACK_MS) },
		})
			.sort({ startsAt: -1 })
			.limit(LISTED_MAX)
			.lean<StormDoc[]>(),
	]);
	return {
		hours,
		now: now.toISOString(),
		settings,
		storms: docs.map((doc) => toStaffStorm(doc, now)),
	};
}

/* ------------------------------ staff changes ----------------------------- */

const settingsText = (s: StormSettings): string =>
	`${s.enabled ? "on" : "off"}, ${s.perDay} a day, ${s.minutes} min each, ${s.gapMinutes} min apart`;

/** What a refused save says of a setting that somebody else changed. */
const SETTING_NOW: Record<string, (value: unknown) => string> = {
	enabled: (on) => nowText("Planned Storms", on ? "on" : "off"),
	gapMinutes: (n) => nowText("Shortest gap", `${n} minutes`),
	minutes: (n) => nowText("Length", `${n} minutes`),
	perDay: (n) => nowText("Storms a day", String(n)),
};

const clock = (at: Date): string =>
	`${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;

/**
 * Saves the settings and plans today and tomorrow again. A Storm players were
 * told about stays as it is, unless Storms are switched off: then every one
 * that has not started is called off. A running Storm always goes on. With
 * `seen` a setting that somebody else changed meanwhile refuses the save, and
 * the others stay as they are stored.
 */
export async function setStormSettings(
	actor: StaffActor,
	{ seen, ...sent }: StormSettingsSave,
	now: Date = new Date()
): Promise<StaffStorms> {
	const hours = await readStormHours(now);
	await changePlan(async (before, session) => {
		const settings = mergeSettings<StormSettings>({
			contract: stormSettingsSchema,
			nowText: (name, value) =>
				SETTING_NOW[name]?.(value) ?? nowText(name, String(value)),
			seen,
			sent,
			stored: before,
		});
		await NetworkStormSettingsModel.updateOne(
			{ key: STORM_SETTINGS_KEY },
			{ $set: settings },
			{ session }
		);
		const told = new Date(now.getTime() + NOTICE_MS);
		await NetworkStormModel.deleteMany(
			{
				byStaff: false,
				cancelledAt: null,
				noticedAt: null,
				startsAt: { $gt: told },
			},
			{ session }
		);
		if (!settings.enabled) {
			await NetworkStormModel.updateMany(
				{ cancelledAt: null, startsAt: { $gt: now } },
				{ $set: { cancelledAt: now } },
				{ session }
			);
		}
		const days = planDays(now);
		await NetworkStormDayModel.deleteMany({ day: { $in: days } }, { session });
		if (settings.enabled) {
			for (const day of days) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction, tomorrow keeps the gap from today
				await planOneDay(day, settings, { hours, now }, session);
			}
		}
		await logStaffAction(
			actor,
			`changed the ${STORM_LABEL} settings from "${settingsText(before)}" to "${settingsText(settings)}"`,
			{ session }
		);
	});
	return await staffStorms(now);
}

/** One more Storm for every server, after the notice, also while the plan is off. */
export async function startStorm(
	actor: StaffActor,
	now: Date = new Date()
): Promise<StaffStorms> {
	await changePlan(async (settings, session) => {
		const start =
			Math.ceil((now.getTime() + NOTICE_MS) / MINUTE_MS) * MINUTE_MS;
		const span = { end: start + settings.minutes * MINUTE_MS, start };
		const day = utcDay(start);
		const rows = await stormsAround(day, session);
		const gapMs = settings.gapMinutes * MINUTE_MS;
		const near = rows.find(
			(row) => !(row.cancelledAt || keepsGap(span, [spanOf(row)], gapMs))
		);
		if (near) {
			throw conflict(
				`Too close to the Storm at ${clock(near.startsAt)}: Storms are at least ${settings.gapMinutes} minutes apart`
			);
		}
		const stormId = stormIdOf("staff", day, nextNumber("staff", day, rows));
		await NetworkStormModel.create(
			[
				{
					byStaff: true,
					day,
					endsAt: new Date(span.end),
					startsAt: new Date(span.start),
					stormId,
				},
			],
			{ session }
		);
		await logStaffAction(
			actor,
			`started the ${STORM_LABEL} ${stormId} for ${clock(new Date(start))} on every server`,
			{ session }
		);
	});
	return await staffStorms(now);
}

/** Calls a Storm off, or ends the running one: servers stop at their next poll. */
export async function cancelStorm(
	actor: StaffActor,
	stormId: string,
	now: Date = new Date()
): Promise<StaffStorms> {
	await changePlan(async (_settings, session) => {
		const doc = await NetworkStormModel.findOne({ stormId }, null, {
			session,
		}).lean<StormDoc>();
		if (!doc) {
			throw notFound("Unknown Storm");
		}
		const state = stormState(doc, now);
		if (state === "over" || state === "cancelled") {
			throw conflict(
				state === "over"
					? "This Storm is over already"
					: "This Storm is cancelled already"
			);
		}
		await NetworkStormModel.updateOne(
			{ stormId },
			{ $set: { cancelledAt: now } },
			{ session }
		);
		await logStaffAction(
			actor,
			`${state === "running" ? "ended" : "cancelled"} the ${STORM_LABEL} ${stormId} of ${clock(doc.startsAt)}`,
			{ session }
		);
	});
	return await staffStorms(now);
}
