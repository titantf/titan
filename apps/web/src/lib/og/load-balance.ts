/**
 * The share cards of the balance votes. Of a suggested change (#1706): the
 * weapon or subtitle, what changes on it, who suggested it and the votes. Of a
 * weapon (#1870): its picture and what it does now. Null when there is none.
 */
import {
	BALANCE_LISTS,
	isBalanceList,
	isBanList,
	isTextList,
	listItem,
	listItemName,
	listTitle,
} from "@hype/contracts/balance/lists";
import { changeLine } from "@hype/contracts/balance/stat-words";
import {
	type BalanceLive,
	type BalanceSuggestion,
	suggestedChanges,
} from "@hype/contracts/balance/suggestions";
import { DEFAULT_ASSET_BASE, iconUrl } from "@hype/tf-stage";

import { modeCover } from "@/components/servers/modes";
import { balanceOverview } from "@/lib/balance/overview";
import { weaponPicture } from "@/lib/balance/weapon-picture";

import type { DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { clampText, formatCount } from "./text";
import { CARD_CACHE } from "./theme";

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const ALT_TEXT = 200;

export async function loadBalance(
	id: string | undefined
): Promise<DetailCardModel | null> {
	if (!(id && OBJECT_ID.test(id))) {
		return null;
	}
	const suggestion = await cardRead<BalanceSuggestion>(
		`/api/balance/suggestions/${id}`,
		CARD_CACHE.vote
	);
	if (!suggestion) {
		return null;
	}
	const { after, author, before, downvotes, list, upvotes, weapon } =
		suggestion;
	const text = suggestedChanges(before, after).map(changeLine).join(", ");
	return {
		alt: clampText(
			`A suggested change to ${listItemName(list, weapon.name)} on Titan's ${BALANCE_LISTS[list].where}: ${text}`,
			ALT_TEXT
		),
		art: { kind: "cover", src: modeCover("classic") },
		facts: [
			{ label: "For", value: formatCount(upvotes) },
			{ label: "Against", value: formatCount(downvotes) },
		],
		kind: `${BALANCE_LISTS[list].label} ${isBanList(list) ? "weapon ban" : listItem(list)} vote`,
		person: { avatar: author.avatar || null, name: author.name },
		text,
		title: weapon.name,
	};
}

/** The address of a weapon's picture; null for one without. */
function pictureOf(id: string): string | null {
	const found = weaponPicture(id);
	if (!found) {
		return null;
	}
	return "icon" in found ? iconUrl(DEFAULT_ASSET_BASE, found.icon) : found.src;
}

export async function loadBalanceWeapon(
	list: string | undefined,
	id: string | undefined
): Promise<DetailCardModel | null> {
	if (!(id && isBalanceList(list)) || isTextList(list)) {
		return null;
	}
	const live = await cardRead<BalanceLive>(
		`/api/balance/${list}`,
		CARD_CACHE.vote
	);
	const weapon = live
		? balanceOverview(list, live).find((one) => one.id === id)
		: undefined;
	if (!weapon) {
		return null;
	}
	const { name, open, stats } = weapon;
	const now = stats.map((stat) => stat.text).join(", ");
	const normal = isBanList(list) ? "Allowed" : "Same as in normal TF2";
	const text = now || normal;
	return {
		alt: clampText(
			`${name} on Titan's ${BALANCE_LISTS[list].where}: ${text}`,
			ALT_TEXT
		),
		art: { kind: "item", src: pictureOf(id) },
		facts:
			open.length > 0
				? [{ label: "Open votes", value: formatCount(open.length) }]
				: [],
		kind: listTitle(list),
		text,
		title: name,
	};
}
