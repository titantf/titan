/**
 * What the share card of one weapon of the Weapondex shows (#4586): its
 * picture and number, and how many robots and missions carry it.
 */
import {
	type WeaponDexPage,
	weaponDexNumber,
} from "@hype/contracts/weapons/dex";
import { DEFAULT_ASSET_BASE, iconUrl } from "@hype/tf-stage";

import { weaponPicture } from "@/lib/balance/weapon-picture";

import type { DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { countOf, formatCount } from "./text";
import { CARD_CACHE } from "./theme";

/** The address of its TF2 picture; null for a weapon without one. */
function pictureOf(id: number): string | null {
	const found = weaponPicture(String(id));
	if (!found) {
		return null;
	}
	return "icon" in found ? iconUrl(DEFAULT_ASSET_BASE, found.icon) : found.src;
}

export function weaponCard({
	id,
	name,
	obtainable,
	robots,
}: Pick<
	WeaponDexPage,
	"id" | "name" | "obtainable" | "robots"
>): DetailCardModel {
	const number = weaponDexNumber(id);
	const start = `${name}, weapon ${number} in the titan.tf Weapondex`;
	const carried = robots
		? `${start}: ${countOf(robots.robots, "robot")} in ${countOf(robots.missions, "mission")}`
		: start;
	return {
		alt: obtainable ? carried : `${carried}. Players can't get it`,
		art: { kind: "item", src: pictureOf(id) },
		facts: [
			{ label: "Number", value: number },
			...(robots
				? [
						{ label: "Robots", value: formatCount(robots.robots) },
						{ label: "Missions", value: formatCount(robots.missions) },
					]
				: []),
		],
		kind: "Weapondex",
		title: name,
	};
}

/** `/weapons/<name>`. */
export async function loadWeaponCard(
	slug: string | undefined
): Promise<DetailCardModel | null> {
	if (!slug) {
		return null;
	}
	const weapon = await cardRead<WeaponDexPage>(
		`/api/weapons/${encodeURIComponent(slug)}`,
		CARD_CACHE.catalogue
	);
	// "missions" and the like are other answers of the same API.
	return weapon?.slug === slug ? weaponCard(weapon) : null;
}
