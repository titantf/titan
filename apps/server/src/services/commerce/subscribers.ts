// Titan Plus subscribers for the staff console (/admin/subscribers): who has
// it now, since when, until when, and how the latest time was obtained.
// Staff who only have Titan Plus as a staff perk are not subscribers; the
// rule is in ./staff-perk.ts. No payment amounts leave this file.
//
// Two ways to build a page:
//  - the default order (by end date) with no derived filter pages straight
//    over the partial `Profile.plusUntil` index (the counts use it too);
//  - `source`, `renews` and the orders by `since` or name are derived from
//    several collections (./subscriber-facts.ts), so no index can serve them.
//    The rows of the status are read (at most DERIVED_SCAN_CAP; the players
//    with Titan Plus are a small set), then filtered, sorted and paged in
//    memory.
import {
	SUBSCRIBER_ENDED_DAYS,
	SUBSCRIBER_ENDING_DAYS,
	type SubscriberCounts,
	type SubscriberSort,
	type SubscriberSource,
	type SubscriberStatus,
} from "@hype/contracts/staff-people";
import { PLUS_LIFETIME, ProfileModel } from "@hype/db";

import { profileQuery } from "../admin/user-query";
import { isLifetime } from "./plus";
import { sortBy } from "./sort";
import { chargingUserIds, staffPerkUserIds } from "./staff-perk";
import { loadPlusFacts } from "./subscriber-facts";
import type { ObjectId } from "./types";

const DAY_MS = 86_400_000;

/** Most rows read for a derived filter or order (see the top of this file). */
export const DERIVED_SCAN_CAP = 5000;

export interface SubscriberDto {
	avatar: string;
	daysLeft: number | null;
	id: string;
	lifetime: boolean;
	months: number;
	name: string;
	plusUntil: Date | null;
	renews: boolean;
	since: Date | null;
	source: SubscriberSource;
	staffPerk: boolean;
	steamId: string;
}

export interface SubscriberSearch {
	limit: number;
	page: number;
	q?: string | undefined;
	/** Only players with (true) or without (false) a subscription that renews. */
	renews?: boolean | undefined;
	sort?: SubscriberSort | undefined;
	source?: SubscriberSource | undefined;
	/** `all`: everybody active, staff perks included. */
	status: SubscriberStatus | "all";
}

interface ProfileLite {
	avatar?: string;
	name?: string;
	plusUntil: Date;
	steamId: string;
	userId: ObjectId;
}

const PROFILE_FIELDS = {
	avatar: 1,
	name: 1,
	plusUntil: 1,
	steamId: 1,
	userId: 1,
} as const;

/**
 * `Profile.plusUntil` range of a status, served by the partial
 * `{ plusUntil: 1, _id: 1 }` index (packages/db/src/models/profile-indexes.ts).
 */
export function untilRange(
	status: SubscriberSearch["status"],
	now: Date
): Record<string, Date> {
	const at = now.getTime();
	switch (status) {
		case "ending":
			return {
				$gt: now,
				$lte: new Date(at + SUBSCRIBER_ENDING_DAYS * DAY_MS),
			};
		case "lifetime":
			return { $gte: PLUS_LIFETIME };
		case "ended":
			return {
				$gte: new Date(at - SUBSCRIBER_ENDED_DAYS * DAY_MS),
				$lte: now,
			};
		default:
			return { $gt: now };
	}
}

async function toRows(
	profiles: ProfileLite[],
	perk: Set<string>,
	now: Date
): Promise<SubscriberDto[]> {
	const userIds = profiles.map((p) => p.userId);
	const [facts, charging] = await Promise.all([
		loadPlusFacts(userIds),
		// The rule `endPlus` refuses by (./subscriber-end).
		chargingUserIds(userIds),
	]);
	return profiles.map((p) => {
		const id = String(p.userId);
		const f = facts.get(id);
		const lifetime = isLifetime(p.plusUntil);
		const left = p.plusUntil.getTime() - now.getTime();
		return {
			avatar: p.avatar ?? "",
			daysLeft: lifetime ? null : Math.max(0, Math.ceil(left / DAY_MS)),
			id,
			lifetime,
			months: f?.months ?? 0,
			name: p.name ?? "",
			plusUntil: lifetime ? null : p.plusUntil,
			renews: charging.has(id),
			since: f?.since ? new Date(f.since) : null,
			source: f?.last?.source ?? "unknown",
			staffPerk: perk.has(id),
			steamId: p.steamId,
		};
	});
}

const byName = new Intl.Collator("en", { sensitivity: "base" });

/** By `since`; players without a known `since` always come last. */
const bySince =
	(direction: 1 | -1) =>
	(a: SubscriberDto, b: SubscriberDto): number => {
		if (!(a.since && b.since)) {
			return Number(!a.since) - Number(!b.since);
		}
		return direction * (a.since.getTime() - b.since.getTime());
	};

/** In-memory order of the derived path. `ending` keeps the order of the read. */
export function sortSubscribers(
	rows: SubscriberDto[],
	sort: SubscriberSort
): SubscriberDto[] {
	switch (sort) {
		case "newest":
			return rows.toSorted(bySince(-1));
		case "longest":
			return rows.toSorted(bySince(1));
		case "name":
			return rows.toSorted(
				(a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id)
			);
		default:
			return rows;
	}
}

/** Totals per status over all subscribers (staff perks left out). */
async function subscriberCounts(
	perk: Set<string>,
	now: Date
): Promise<SubscriberCounts> {
	const count = (status: SubscriberStatus) =>
		ProfileModel.countDocuments({
			plusUntil: untilRange(status, now),
			userId: { $nin: [...perk] },
		});
	const [active, ending, lifetime, ended] = await Promise.all([
		count("active"),
		count("ending"),
		count("lifetime"),
		count("ended"),
	]);
	return { active, ended, ending, lifetime };
}

/**
 * One page of subscribers. Default order: ending soonest first (lifetime
 * last); for `ended` the most recently ended first.
 */
export async function listSubscribers(
	input: SubscriberSearch,
	now = new Date()
): Promise<{
	counts: SubscriberCounts;
	items: SubscriberDto[];
	total: number;
}> {
	const perk = await staffPerkUserIds(now);
	const filter = {
		...profileQuery(input.q),
		plusUntil: untilRange(input.status, now),
		...(input.status === "all" ? {} : { userId: { $nin: [...perk] } }),
	};
	const direction = input.status === "ended" ? -1 : 1;
	const sort = input.sort ?? "ending";
	const skip = (input.page - 1) * input.limit;
	const find = () =>
		ProfileModel.find(filter, PROFILE_FIELDS).sort(
			sortBy(["plusUntil", direction], ["_id", direction])
		);

	const derived =
		sort !== "ending" || Boolean(input.source) || input.renews !== undefined;
	if (derived) {
		const [profiles, counts] = await Promise.all([
			find().limit(DERIVED_SCAN_CAP).lean<ProfileLite[]>(),
			subscriberCounts(perk, now),
		]);
		const rows = sortSubscribers(
			(await toRows(profiles, perk, now)).filter(
				(r) =>
					(!input.source || r.source === input.source) &&
					(input.renews === undefined || r.renews === input.renews)
			),
			sort
		);
		return {
			counts,
			items: rows.slice(skip, skip + input.limit),
			total: rows.length,
		};
	}
	const [profiles, total, counts] = await Promise.all([
		find().skip(skip).limit(input.limit).lean<ProfileLite[]>(),
		ProfileModel.countDocuments(filter),
		subscriberCounts(perk, now),
	]);
	return { counts, items: await toRows(profiles, perk, now), total };
}
