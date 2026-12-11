// Titan Farm: the rows of the seed, shop and friends sheets, built from the
// server's answers (`/api/farm` and `/api/farm/friends`). Plain mapping only:
// every number comes from the server or the shared catalogue.
import type { FarmFriend, FarmState } from "@hype/contracts/farm";
import { FARM_CROPS } from "@hype/contracts/farm-catalog";

import { UserChip } from "@/components/casino/user-chip";
import {
	countLabel,
	formatCredits,
	formatDate,
	formatNumber,
} from "@/lib/format";
import type { FarmBeltSeed } from "./farm-belt";
import type { FarmShopRow } from "./farm-sheets";
import type { FarmFriendRow } from "./farm-sheets-social";

export function seedRows(farm: FarmState): FarmBeltSeed[] {
	return FARM_CROPS.map((crop) => ({
		count: farm.seeds[crop.id] ?? 0,
		id: crop.id,
		name: crop.name,
		note: `${formatNumber(crop.water)} drips to harvest`,
	}));
}

export function shopRows(farm: FarmState): FarmShopRow[] {
	return FARM_CROPS.map((crop) => ({
		blurb: crop.blurb,
		facts: [
			`${formatNumber(crop.water)} drips to grow`,
			`Pays ${formatCredits(crop.creditsCents)} and ${formatNumber(crop.xp)} XP`,
		],
		id: crop.id,
		name: crop.name,
		owned: farm.seeds[crop.id] ?? 0,
		price: crop.priceCents,
	}));
}

/** A friend whose follow is too new can be watered from `eligibleAt` on. */
export function friendRow(friend: FarmFriend): FarmFriendRow {
	return {
		crop: friend.crop ? { id: friend.crop.id, name: friend.crop.name } : null,
		id: friend.steamId,
		lockedLabel: friend.eligibleAt
			? `From ${formatDate(friend.eligibleAt)}`
			: undefined,
		name: friend.name,
		stageName: friend.crop?.stageName,
		watered: friend.wateredToday,
		who: (
			<UserChip
				user={{
					avatar: friend.avatar,
					id: friend.steamId,
					name: friend.name,
					nameColor: "",
					steamId: friend.steamId,
				}}
			/>
		),
	};
}

/** The line under the friends list: today's count and when the day turns. */
export const friendsNote = (today: number, perDay: number) =>
	`${formatNumber(today)} of ${formatNumber(perDay)} friends watered today. A new day starts at 00:00 UTC.`;

/** The daily sheet's words for a check-in that gives `seeds` seeds of one crop. */
export function checkInSeedText(seeds: number) {
	const count = countLabel(seeds, "seed");
	return {
		count,
		lead: `Check in once a day for bonus drips and ${seeds === 1 ? "a seed" : count}.`,
	};
}

/** The line under the shop: what the farm paid this week against the cap. */
export const weekNote = (farm: FarmState) =>
	`Farm pay this week ${formatCredits(farm.week.paidCents)} of ${formatCredits(farm.week.capCents)}. Resets ${formatDate(farm.week.resetsAt)}.`;
