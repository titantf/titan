// The limited campaign of the Play page's live feed (#1684): a season pack
// with an end date, from a week before it opens until it closes. The launcher
// counts down to its start and then to its end.
import type { PlayLiveCampaign } from "@hype/contracts/play-live";
import { ChallengeSetModel } from "@hype/db";

import { PREVIEW_MS, SEASON_KEYS } from "../challenges/season-preview";

export interface CampaignRow {
	expiresAt?: Date | null;
	image?: string | null;
	name: string;
	unlockAt?: Date | null;
}

/**
 * Of the campaigns that run now or open within a week, the one that ends
 * first; else null. So a short one goes before the long season around it, and
 * the next one never hides one that still runs.
 */
export function campaignPart(
	rows: readonly CampaignRow[],
	now: Date
): PlayLiveCampaign | null {
	const time = now.getTime();
	const shown = rows.flatMap((row) => {
		const starts = row.unlockAt?.getTime();
		const ends = row.expiresAt?.getTime();
		if (starts === undefined || ends === undefined) {
			return [];
		}
		return ends > time && starts <= time + PREVIEW_MS
			? [{ ends, row, starts }]
			: [];
	});
	const [first] = shown.sort((a, b) => a.ends - b.ends);
	if (!first) {
		return null;
	}
	return {
		endsAt: new Date(first.ends).toISOString(),
		image: first.row.image || null,
		name: first.row.name,
		startsAt: new Date(first.starts).toISOString(),
	};
}

export async function readCampaign(
	now: Date
): Promise<PlayLiveCampaign | null> {
	const rows = await ChallengeSetModel.find(
		{
			enabled: true,
			expiresAt: { $gt: now },
			seasonKey: { $in: SEASON_KEYS },
		},
		{ expiresAt: 1, image: 1, name: 1, unlockAt: 1 }
	).lean<CampaignRow[]>();
	return campaignPart(rows, now);
}
