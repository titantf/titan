// The roster of Defeat the 7 Legends: which seven players are the bosses, in
// which season, and when each wakes. It is data an admin loads from a private
// file (PUT /api/legends/admin/roster), never code, so the public repository
// names no player.
//
// - The season is the one running at `launchAt` (services/progression/
//   seasons); the hunt ends with it.
// - A wake time left out spreads the seven evenly from the launch, the last at
//   least five days before the season ends (`legendWakeTimes`).
// - The whole roster can be replaced until the first hit lands; after that,
//   one legend at a time is changed (PATCH), which is how an unknown class is
//   filled in later.
import {
	type LegendInput,
	type LegendPatch,
	type LegendsRosterInput,
	legendWakeTimes,
} from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendDamageModel,
	LegendDeltaModel,
	LegendHuntModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { HttpError } from "../../lib/errors";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { firstSeasonStart, seasonAtTime } from "../progression/seasons/seasons";

type Id = mongoose.Types.ObjectId;

export interface HuntDoc {
	_id: Id;
	endsAt: Date;
	launchAt: Date;
	season: number;
	settledAt?: Date | null;
}

export const legendsNotFound = () =>
	new HttpError(404, "LEGENDS_NOT_FOUND", "No legends roster is loaded");
const legendsStarted = () =>
	new HttpError(
		409,
		"LEGENDS_STARTED",
		"A legend has been hit: change one legend at a time instead"
	);
const legendsInvalid = (message: string) =>
	new HttpError(400, "LEGENDS_INVALID", message);

const HUNT_FIELDS = {
	endsAt: 1,
	launchAt: 1,
	season: 1,
	settledAt: 1,
} as const;

/**
 * The hunt of the fight at `at`: the latest season's that has launched, over
 * or not. A roster loaded ahead of its season waits for its launch, and the
 * hunt before it goes on until then (#6305).
 */
export async function huntAt(
	at: Date,
	session?: mongoose.ClientSession
): Promise<HuntDoc | null> {
	return await LegendHuntModel.findOne(
		{ launchAt: { $lte: at } },
		HUNT_FIELDS,
		{ session }
	)
		.sort({ season: -1 })
		.lean<HuntDoc>();
}

/**
 * The hunt to show: the one of `huntAt` (a past hunt stays readable), or the
 * one to come while none has launched yet.
 */
export async function latestHunt(
	now: Date = new Date(),
	session?: mongoose.ClientSession
): Promise<HuntDoc | null> {
	return (
		(await huntAt(now, session)) ??
		(await LegendHuntModel.findOne({}, HUNT_FIELDS, { session })
			.sort({ season: -1 })
			.lean<HuntDoc>())
	);
}

/** The season running at `at`: its number and end. */
async function seasonAt(at: Date): Promise<{ endsAt: Date; number: number }> {
	if (!(await firstSeasonStart())) {
		throw legendsInvalid("No season has started yet");
	}
	const season = await seasonAtTime(at);
	if (!season) {
		throw legendsInvalid("The launch is before Season 1");
	}
	return { endsAt: season.endsAt, number: season.number };
}

/** The stored fields of one legend. */
function bossFields(input: Omit<LegendInput, "slot" | "steamId">) {
	return {
		art: input.art,
		className: input.className,
		cosmetics: input.cosmetics,
		maxHealth: input.maxHealth,
		name: input.name,
		power: input.power,
		powerText: input.powerText,
		robotHealth: input.robotHealth,
		team: input.team,
		weapons: input.weapons,
	};
}

/** True once anyone has hit a legend of the hunt. */
async function huntStarted(huntId: Id, session: mongoose.ClientSession) {
	const ids = await LegendBossModel.find({ hunt: huntId }, { _id: 1 })
		.session(session)
		.lean<{ _id: Id }[]>();
	const bossIds = ids.map((b) => b._id);
	if (bossIds.length === 0) {
		return false;
	}
	const [damage, delta, hit] = await Promise.all([
		LegendDamageModel.exists({ bossId: { $in: bossIds } }).session(session),
		LegendDeltaModel.exists({ bossId: { $in: bossIds } }).session(session),
		LegendBossModel.exists({ damage: { $gt: 0 }, hunt: huntId }).session(
			session
		),
	]);
	return Boolean(damage || delta || hit);
}

/** Load (or replace, before the first hit) the seven legends of a season. */
export async function loadRoster(
	actor: StaffActor,
	input: LegendsRosterInput,
	now: Date = new Date()
): Promise<HuntDoc> {
	const launchAt = new Date(input.launchAt);
	const season = await seasonAt(launchAt);
	if (launchAt.getTime() >= season.endsAt.getTime()) {
		throw legendsInvalid("The launch must be before the season ends");
	}
	const spread = legendWakeTimes(launchAt, season.endsAt);
	const docs = input.legends.map((legend) => {
		const wakesAt = legend.wakesAt
			? new Date(legend.wakesAt)
			: (spread[legend.slot - 1] ?? launchAt);
		if (wakesAt.getTime() >= season.endsAt.getTime()) {
			throw legendsInvalid(`Legend ${legend.slot} wakes after the season ends`);
		}
		return {
			...bossFields(legend),
			damage: 0,
			season: season.number,
			slot: legend.slot,
			steamId: legend.steamId,
			wakesAt,
		};
	});
	return await withTransaction(async (session) => {
		// A new hunt ends with its season; a reloaded one keeps the end staff
		// may have moved on /admin/event-dates (#872).
		const hunt = await LegendHuntModel.findOneAndUpdate(
			{ season: season.number },
			{ $set: { launchAt }, $setOnInsert: { endsAt: season.endsAt } },
			{ returnDocument: "after", session, upsert: true }
		).lean<HuntDoc>();
		if (!hunt) {
			throw legendsNotFound();
		}
		if (await huntStarted(hunt._id, session)) {
			throw legendsStarted();
		}
		await LegendBossModel.deleteMany({ hunt: hunt._id }, { session });
		await LegendBossModel.insertMany(
			docs.map((d) => ({ ...d, hunt: hunt._id })),
			{ session }
		);
		await logStaffAction(
			actor,
			`loaded the legends roster of Season ${season.number} (launch ${launchAt.toISOString()}, ${docs.length} legends) at ${now.toISOString()}`,
			{ session }
		);
		return hunt;
	});
}

/**
 * Move the end of the latest hunt (#872: staff extend a running hunt from
 * /admin/event-dates). Legends still standing escape at the new end and the
 * hunt settles then, so a settled or finished hunt cannot move, and the end
 * must stay after every legend's wake time.
 */
export async function setHuntEnd(
	actor: StaffActor,
	endsAt: Date,
	reason: string,
	now: Date = new Date()
): Promise<{ from: Date; to: Date }> {
	return await withTransaction(async (session) => {
		const hunt = await latestHunt(now, session);
		if (!hunt) {
			throw legendsNotFound();
		}
		if (hunt.settledAt) {
			throw legendsInvalid("The hunt has already settled");
		}
		if (now.getTime() >= hunt.endsAt.getTime()) {
			throw legendsInvalid("The hunt has already ended");
		}
		if (endsAt.getTime() <= now.getTime()) {
			throw legendsInvalid("The new end must be in the future");
		}
		if (endsAt.getTime() <= hunt.launchAt.getTime()) {
			throw legendsInvalid("The new end must be after the launch");
		}
		const last = await LegendBossModel.findOne(
			{ hunt: hunt._id },
			{ wakesAt: 1 }
		)
			.sort({ wakesAt: -1 })
			.session(session)
			.lean<{ wakesAt: Date }>();
		if (last && endsAt.getTime() <= last.wakesAt.getTime()) {
			throw legendsInvalid("The new end must be after the last legend wakes");
		}
		const moved = await LegendHuntModel.updateOne(
			{ _id: hunt._id, settledAt: null },
			{ $set: { endsAt } },
			{ session }
		);
		if (moved.matchedCount === 0) {
			throw legendsInvalid("The hunt has already settled");
		}
		await logStaffAction(
			actor,
			`moved the end of the legends hunt of Season ${hunt.season} from ${hunt.endsAt.toISOString()} to ${endsAt.toISOString()}. Reason: ${reason}`,
			{ session }
		);
		return { from: hunt.endsAt, to: endsAt };
	});
}

/** Change one legend of the latest hunt (an unknown class, its health, art). */
export async function patchLegend(
	actor: StaffActor,
	slot: number,
	patch: LegendPatch
): Promise<void> {
	const hunt = await latestHunt();
	if (!hunt) {
		throw legendsNotFound();
	}
	await withTransaction(async (session) => {
		const boss = await LegendBossModel.findOne(
			{ hunt: hunt._id, slot },
			{ beatenAt: 1, damage: 1 }
		)
			.session(session)
			.lean<{ _id: Id; beatenAt: Date | null; damage: number }>();
		if (!boss) {
			throw legendsNotFound();
		}
		const set: Record<string, unknown> = { ...patch };
		if (patch.wakesAt !== undefined) {
			const wakesAt = new Date(patch.wakesAt);
			if (wakesAt.getTime() >= hunt.endsAt.getTime()) {
				throw legendsInvalid("The legend would wake after the season ends");
			}
			set.wakesAt = wakesAt;
		}
		if (patch.maxHealth !== undefined) {
			if (boss.beatenAt) {
				throw legendsInvalid("A beaten legend keeps its health");
			}
			if (patch.maxHealth <= boss.damage) {
				throw legendsInvalid(
					"The health must stay above the damage already dealt"
				);
			}
		}
		await LegendBossModel.updateOne(
			{ _id: boss._id },
			{ $set: set },
			{ session }
		);
		await logStaffAction(
			actor,
			`changed legend ${slot} of Season ${hunt.season}: ${Object.keys(patch).sort().join(", ")}`,
			{ session }
		);
	});
}
