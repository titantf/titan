// Where a kept weapon or a head was kept from, by its `weaponKey`: a robot of
// Mann vs. Machine, or a boss of another mode (#4163, #4593).
import type { CatalogWay } from "@hype/contracts/item-catalog-schemas";

import { makeWay } from "./ways";

/** "…, kept from a giant robot in Mann vs. Machine." (keptWeaponDescription) */
const KEPT_FROM = /kept from (.+?) in Mann vs\. Machine/i;

/** The heads of bosses, by the start of their key. */
const BOSS_HEADS = [
	{
		detail: "Left by some of the bosses you beat",
		href: "/docs/economy/inventory#boss-heads",
		label: "Kept from Freak Fortress",
		start: "head:ff2:",
	},
	{
		detail: "From some of the bosses you get away from or knock out",
		href: "/docs/servers/game-modes#slender-boss-heads",
		label: "Kept from Slender Fortress",
		start: "head:sf:",
	},
] as const;

/** `page`: the weapon's page in the Weapondex, if it has one. */
export function keptWay(
	key: string,
	description: string | null | undefined,
	page: string | null
): CatalogWay {
	const boss = BOSS_HEADS.find(({ start }) => key.startsWith(start));
	if (boss) {
		const { detail, href, label } = boss;
		return makeWay("drop", label, { detail, href });
	}
	const from = KEPT_FROM.exec(description ?? "")?.[1];
	return makeWay("drop", "Kept from Mann vs. Machine", {
		detail: from ? `From ${from}` : "",
		href: page ?? "/drops",
	});
}
