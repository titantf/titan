// The boosts of the events that run now, for one game server. Of each kind
// only the strongest event counts: events never add up.
import { COMMUNITY_BONUS_LIMITS } from "@hype/contracts/community-bonus";
import { EventBoostModel, EventModel } from "@hype/db";

import { DAY_MS } from "../../events/schedule";
import { hostOf } from "../../servers/sponsored/lookup";
import { eventAddressesOf } from "../server-admin/event-hosts";

const XP_BOOST_RE = /\b(xp|exp|experience)\b/i;
const GEM_BOOST_RE = /\bgems?\b/i;
/** Extra gems a drop of an event without a strength of its own (legacy). */
const EVENT_GEMS = 1;

/** The event whose boost counts ("" = none), and how much it adds. */
export interface EventBoostInForce {
	strength: number;
	title: string;
}

const NONE: EventBoostInForce = { strength: 0, title: "" };

const stronger = (
	best: EventBoostInForce,
	next: EventBoostInForce
): EventBoostInForce => (next.strength > best.strength ? next : best);

/** The events on this server: `serverIp` may leave out the port, see eventAddressesOf. */
async function onServer<T extends { serverIp?: string | null }>(
	events: readonly T[],
	address: string
): Promise<T[]> {
	const host = hostOf(address);
	const names = events.some((e) => e.serverIp === host)
		? await eventAddressesOf({ address })
		: [address];
	return events.filter((e) => !e.serverIp || names.includes(e.serverIp));
}

export async function activeEventBoosts(
	address: string,
	now: Date
): Promise<{ gems: EventBoostInForce; xp: EventBoostInForce }> {
	const events = await EventModel.find({
		$or: [
			{ endAt: { $gte: now } },
			// An all-day event (endAt == startAt) runs 24 h from its start.
			{
				$expr: { $eq: ["$endAt", "$startAt"] },
				startAt: { $gt: new Date(now.getTime() - DAY_MS) },
			},
		],
		deleted: false,
		pending: false,
		startAt: { $lte: now },
	})
		.select("_id parentId serverIp title")
		.limit(50)
		.lean();
	const relevant = await onServer(events, address);
	if (relevant.length === 0) {
		return { gems: NONE, xp: NONE };
	}
	const ids = relevant.flatMap((e) =>
		e.parentId ? [e._id, e.parentId] : [e._id]
	);
	const boosts = await EventBoostModel.find({ eventId: { $in: ids } })
		.select("eventId strength text")
		.lean();
	let gems = NONE;
	let xp = NONE;
	for (const { eventId, strength, text } of boosts) {
		const title =
			relevant.find(
				(e) =>
					String(e._id) === String(eventId) ||
					String(e.parentId) === String(eventId)
			)?.title ?? "";
		const { drops: gemLimits, xp: xpLimits } = COMMUNITY_BONUS_LIMITS;
		if (XP_BOOST_RE.test(text)) {
			// The usual event boost is the most one may give.
			const pct = Math.min(strength ?? xpLimits.max, xpLimits.max);
			xp = stronger(xp, { strength: pct, title });
		}
		if (GEM_BOOST_RE.test(text)) {
			const extra = Math.min(strength ?? EVENT_GEMS, gemLimits.max);
			gems = stronger(gems, { strength: extra, title });
		}
	}
	return { gems, xp };
}
