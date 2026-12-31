// Every way to get a weapon (#4586), as lines of "How to get it".
import type { CatalogWay } from "@hype/contracts/item-catalog-schemas";
import type { WeaponDexPage } from "@hype/contracts/weapons/dex";

import { chestLabel } from "@/components/inventory/chest-label";
import { countLabel } from "@/lib/format";

import { chanceText } from "./weapon-words";

/** The robots that carry it, further down on the same page. */
export const ROBOTS_ID = "weapon-robots";

// The chance stands in `detail`: the list's own chance text stops at 0.01%,
// and one weapon out of the whole pool can be rarer than that.
const way = (
	line: Pick<CatalogWay, "detail" | "href" | "label" | "source">
): CatalogWay => ({ chance: null, price: null, state: "now", ...line });

/** Finds, the chests from worst to best, then robots. */
export function weaponWays({
	chests,
	find,
	mvm,
}: Pick<WeaponDexPage, "chests" | "find" | "mvm">): CatalogWay[] {
	const ways: CatalogWay[] = [];
	if (find) {
		const every = countLabel(
			Math.max(1, Math.round(find.everySeconds / 60)),
			"minute"
		);
		ways.push(
			way({
				detail: `${chanceText(find.chancePct)} chance each roll, one roll every ${every} of active play, up to ${countLabel(find.perDay, "weapon")} a day`,
				href: "/docs/servers/robot-weapons#weapons-from-play-time-and-chests",
				label: "Found while playing",
				source: "drop",
			})
		);
	}
	for (const chest of chests) {
		ways.push(
			way({
				detail: `${chanceText(chest.chancePct)} chance`,
				href: chest.href,
				label: chestLabel(chest),
				source: "chest",
			})
		);
	}
	const normal = mvm.find(({ mode }) => mode === "normal") ?? mvm[0];
	if (normal) {
		ways.push(
			way({
				detail: `${chanceText(normal.chancePct)} chance from a robot, ${chanceText(normal.giantChancePct)} from a giant one`,
				href: `#${ROBOTS_ID}`,
				label: "Robots that fight with it",
				source: "reward",
			})
		);
	}
	return ways;
}
