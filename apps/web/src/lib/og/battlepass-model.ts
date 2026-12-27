/**
 * The share card and search text of a battle pass (#435): its banner, else
 * its rarest rewards, how many tiers and rewards it has, and the day (UTC)
 * it starts or ends. Pure; load-battlepass.ts reads the data.
 */
import { plainText } from "@hype/contracts/colour-codes";
import { normalizeQuality, qualifiedName } from "@hype/contracts/items";
import type { BattlepassDetail } from "@hype/contracts/progression";

import {
	countRewards,
	shortDate,
	topRewards,
} from "@/components/battlepass/campaign-look";
import { battlepassDescription, listOf } from "@/lib/seo-schema-content";

import { itemArt } from "./arcade-parts";
import type { DetailArt, DetailCardModel } from "./detail-card";
import { GRID_MAX } from "./detail-layout";
import { clampText, countOf, formatCount } from "./text";

/** A battle pass's name in the address, `/battlepass/<slug>`. */
export const BATTLEPASS_SLUG_RE = /^[a-z0-9-_]{1,64}$/i;

const NAME_MAX = 90;
/** Rewards named in the text. */
const NAMED = 3;

/** The pass's name without colour codes. */
export const battlepassName = ({ name }: { name: string }): string =>
	clampText(plainText(name), NAME_MAX);

/**
 * The names of the rarest rewards, each once: a chest comes in many qualities.
 * A pass that gives nothing but chests names the qualities ("Mythic Chest").
 */
const topNames = ({ levels }: BattlepassDetail): string[] => {
	const rewards = topRewards(levels, countRewards(levels))
		.map(({ name, quality }) => ({ name: plainText(name).trim(), quality }))
		.filter(({ name }) => name);
	const names = new Set(rewards.map(({ name }) => name));
	const shown =
		names.size === 1 && rewards.length > 1
			? rewards.map(({ name, quality }) =>
					qualifiedName(normalizeQuality(quality), name)
				)
			: names;
	return [...new Set(shown)].slice(0, NAMED);
};

/** "Starts", "Ends" or "Ended" with its day; null when no date is set. */
function whenOf(
	{ campaign }: BattlepassDetail,
	now: Date
): { label: string; value: string } | null {
	const starts = shortDate(campaign.startsAt);
	if (starts && new Date(campaign.startsAt) > now) {
		return { label: "Starts", value: starts };
	}
	const ends = shortDate(campaign.endsAt);
	if (!ends) {
		return null;
	}
	const over = new Date(campaign.endsAt) <= now;
	return { label: over ? "Ended" : "Ends", value: ends };
}

const artOf = ({ campaign, levels }: BattlepassDetail): DetailArt =>
	campaign.banner
		? { kind: "cover", src: campaign.banner }
		: { items: topRewards(levels, GRID_MAX).map(itemArt), kind: "items" };

/** The card of a battle pass. */
export function battlepassCard(
	detail: BattlepassDetail,
	now = new Date()
): DetailCardModel {
	const title = battlepassName(detail.campaign);
	const tiers = detail.levels.length;
	const rewards = countRewards(detail.levels);
	const names = topNames(detail);
	const text = names.length > 0 ? `Rewards include ${listOf(names)}.` : null;
	const when = whenOf(detail, now);
	const counts = [
		tiers > 0 ? countOf(tiers, "tier") : "",
		rewards > 0 ? countOf(rewards, "reward") : "",
	].filter(Boolean);
	return {
		alt: [
			`${title}, a battle pass on titan.tf`,
			counts.length > 0 ? ` with ${listOf(counts)}` : "",
			when ? `. ${when.label} ${when.value}.` : ".",
		].join(""),
		art: artOf(detail),
		facts: [
			...(tiers > 0 ? [{ label: "Tiers", value: formatCount(tiers) }] : []),
			...(rewards > 0
				? [{ label: "Rewards", value: formatCount(rewards) }]
				: []),
			...(when ? [when] : []),
		],
		kind: "Battle pass",
		text,
		title,
	};
}

/** Title and description of a battle pass's page. */
export function battlepassSeo(detail: BattlepassDetail): {
	description: string;
	title: string;
} {
	const { campaign, levels } = detail;
	const name = battlepassName(campaign);
	return {
		description: battlepassDescription({
			endsAt: campaign.endsAt,
			name,
			rewards: countRewards(levels),
			startsAt: campaign.startsAt,
			tiers: levels.length,
			top: topNames(detail),
		}),
		title: `${name} · Battle Pass`,
	};
}
