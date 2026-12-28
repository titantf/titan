// Work package: progression — battle pass (legacy battlepass.php).

import { plainText } from "@hype/contracts/colour-codes";
import { itemImageUrl } from "@hype/contracts/items";
import type {
	BattlepassDetail,
	BattlepassLevel,
	BattlepassProgressView,
	CampaignSummary,
} from "@hype/contracts/progression";
import type { mongoose } from "@hype/db";
import { dateOrNull, isoOrNull } from "@hype/db/lib/created-at";

export type {
	BattlepassDetail,
	BattlepassLevel,
	BattlepassProgressView,
	CampaignSummary,
	RewardItem,
} from "@hype/contracts/progression";

import {
	BattlepassProgressModel,
	BattlepassRewardModel,
	CampaignModel,
	MAX_SWORDS,
	ProfileModel,
} from "@hype/db";
import { BATTLEPASS } from "@hype/game-contract";

interface CampaignLean {
	_id: mongoose.Types.ObjectId;
	banner?: string | null;
	/** Absent on the legacy campaign imported without dates. */
	endsAt?: Date | null;
	name: string;
	slug: string;
	startsAt?: Date | null;
}

const ESCAPED_NEWLINE = /\\[rn]/g;

/** Legacy display cleanup: strip `#RRGGBB` colour codes, un-double quotes. */
export const cleanItemText = (text: string | null | undefined): string =>
	plainText(text).replace(ESCAPED_NEWLINE, " ").trim();

/** Only http(s) or site-relative banner URLs are rendered (legacy echoed raw). */
export function safeUrl(url: string | null | undefined): string {
	if (!url) {
		return "";
	}
	if (url.startsWith("/") && !url.startsWith("//")) {
		return url;
	}
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" || parsed.protocol === "http:"
			? parsed.toString()
			: "";
	} catch {
		return "";
	}
}

export const toCampaignSummary = (
	c: CampaignLean,
	now = new Date()
): CampaignSummary => ({
	banner: safeUrl(c.banner),
	// No end date: never running, so it lists as ended. "" is the wire value for no date.
	ended: (dateOrNull(c.endsAt)?.getTime() ?? 0) < now.getTime(),
	endsAt: isoOrNull(c.endsAt) ?? "",
	id: String(c._id),
	name: c.name,
	slug: c.slug,
	startsAt: isoOrNull(c.startsAt) ?? "",
});

/**
 * The passes players may see, wherever they are listed. The next season's is
 * made a little early (./seasons/pass.ts): it is listed from its start.
 */
export const listedCampaigns = (now = new Date()) => ({
	$nor: [{ seasonNumber: { $gte: 1 }, startsAt: { $gt: now } }],
	enabled: true,
});

/** Listed campaigns, newest first (legacy: WHERE enabled != 0 ORDER BY start DESC). */
export async function listCampaigns(): Promise<CampaignSummary[]> {
	const rows = await CampaignModel.find(listedCampaigns())
		.sort({ startsAt: -1 })
		.limit(200)
		.lean<CampaignLean[]>();
	return rows.map((c) => toCampaignSummary(c));
}

interface StoreItemLean {
	_id: mongoose.Types.ObjectId;
	description?: string | null;
	image?: string | null;
	name?: string | null;
	quality?: string | null;
}

/** Legacy dynamic columns that the core Profile keeps under `stats`. */
const PROFILE_STAT_FALLBACK: Record<
	string,
	"battlepassKillingCamp" | "battlepassTourOfDestruction"
> = {
	killingcamp: "battlepassKillingCamp",
	tourofdestruction: "battlepassTourOfDestruction",
};

interface LegacyProgressProfile {
	campaignProgress?: Record<
		string,
		{ level?: number | null; swords?: number | null } | undefined
	> | null;
	stats?: Partial<
		Record<"battlepassKillingCamp" | "battlepassTourOfDestruction", number>
	> | null;
}

async function progressFor(
	campaign: CampaignLean,
	userId: string | mongoose.Types.ObjectId
): Promise<BattlepassProgressView> {
	const row = await BattlepassProgressModel.findOne({
		campaignId: campaign._id,
		userId,
	}).lean();
	if (row) {
		return {
			level: row.level ?? 0,
			maxSwords: MAX_SWORDS,
			swords: Math.min(MAX_SWORDS, row.swords ?? 0),
			xp: row.xp ?? 0,
			xpPerLevel: BATTLEPASS.xpPerLevel,
		};
	}
	// No BattlepassProgress row yet: fall back to the imported legacy columns
	// (swords_<slug> / battlepass_<slug> → Profile.campaignProgress.<slug>, and
	// the two original campaigns' levels → Profile.stats).
	const statKey = PROFILE_STAT_FALLBACK[campaign.slug];
	const profile = await ProfileModel.findOne(
		{ userId },
		{
			[`campaignProgress.${campaign.slug}`]: 1,
			...(statKey ? { [`stats.${statKey}`]: 1 } : {}),
		}
	).lean<LegacyProgressProfile>();
	const legacy = profile?.campaignProgress?.[campaign.slug];
	const statLevel = statKey ? (profile?.stats?.[statKey] ?? 0) : 0;
	return {
		level: Math.max(legacy?.level ?? 0, statLevel),
		maxSwords: MAX_SWORDS,
		swords: Math.min(MAX_SWORDS, Math.max(0, legacy?.swords ?? 0)),
		xp: 0,
		xpPerLevel: BATTLEPASS.xpPerLevel,
	};
}

/**
 * Campaign track by slug (enabled only). Levels are returned from the lowest
 * rewarded level (0 if any) up to MAX(level) inclusive — legacy looped
 * `0..max-1`, which hid the top level's rewards.
 */
export async function getBattlepass(
	slug: string,
	userId: string | mongoose.Types.ObjectId | null
): Promise<BattlepassDetail | null> {
	const campaign = await CampaignModel.findOne({
		enabled: true,
		slug: slug.toLowerCase(),
	}).lean<CampaignLean>();
	if (!campaign) {
		return null;
	}
	const rewards = await BattlepassRewardModel.find({ campaignId: campaign._id })
		.sort({ level: 1 })
		.populate<{ itemId: StoreItemLean | null }>("itemId")
		.lean();
	const maxLevel = rewards.reduce((m, r) => Math.max(m, r.level), 0);
	const minLevel = rewards.some((r) => r.level === 0) ? 0 : 1;
	const levels: BattlepassLevel[] = [];
	for (let level = minLevel; level <= maxLevel && rewards.length; level += 1) {
		levels.push({
			items: rewards
				.filter((r) => r.level === level && r.itemId)
				.map((r) => {
					const item = r.itemId as StoreItemLean;
					return {
						description: cleanItemText(item.description),
						id: String(item._id),
						image: itemImageUrl(item.image),
						key: String(r._id),
						name: cleanItemText(item.name),
						quality: item.quality ?? "Common",
					};
				}),
			level,
		});
	}
	return {
		campaign: toCampaignSummary(campaign),
		levels,
		maxLevel,
		progress: userId ? await progressFor(campaign, userId) : null,
	};
}
