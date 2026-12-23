// Season-end titles (#473), from the `season-rollover` job: once a frozen
// season has paid its top 100 (./rewards.ts), each paid player gets the title
// of their best placement, the same three places as the season badges. A
// skipped place (banned, deleted, left out) gets no title.
//
// Once only: a player with any grant of the season, open or taken back, is
// passed over, and a season whose titles all went out gets a marker. A run
// that stopped or failed halfway has no marker, so the next one finishes it.
import { earnedTitleKey } from "@hype/contracts/title-keys";
import { TITLE_TONE_HEX, type TitleTone } from "@hype/contracts/titles-catalog";
import {
	type mongoose,
	SeasonModel,
	SeasonRewardModel,
	TitleGrantModel,
} from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import {
	ensureGrant,
	ensureTitleDefinition,
	type TitleDefinitionInput,
} from "../../titles/grants";
import { hasMarker, writeMarker } from "../../titles/title-markers";

/** `TitleGrant.source` of the grants made here. */
export const SEASON_TITLE_SOURCE = "season";

/** Best placement first: a player gets the first one they reached. */
const PLACES: readonly {
	place: string;
	text: string;
	tone: TitleTone;
	top: number;
}[] = [
	{ place: "top1", text: "Champion", tone: "gold", top: 1 },
	{ place: "top10", text: "Top 10", tone: "blue", top: 10 },
	{ place: "top100", text: "Top 100", tone: "green", top: 100 },
];

/** `data_migrations` marker of a season whose titles all went out. */
export const seasonTitlesMarker = (season: number) => `season-titles-${season}`;

/** The title of a final place; null outside the top 100 (pure). */
export function seasonTitleOf(
	season: number,
	rank: number
): TitleDefinitionInput | null {
	const found = PLACES.find(({ top }) => rank <= top);
	return found
		? {
				color: TITLE_TONE_HEX[found.tone],
				key: earnedTitleKey("season", String(season), found.place),
				text: `Season ${season} ${found.text}`,
			}
		: null;
}

export interface SeasonTitlesResult {
	/** Grants that threw (logged; the next run tries again). */
	failed: number;
	granted: number;
	season: number;
}

async function grantTitlesOf(
	season: number,
	signal?: AbortSignal
): Promise<SeasonTitlesResult> {
	const keys = PLACES.map(({ place }) =>
		earnedTitleKey("season", String(season), place)
	);
	const [places, grants] = await Promise.all([
		SeasonRewardModel.find(
			{ season, status: "paid" },
			{ _id: 0, rank: 1, userId: 1 }
		)
			.sort({ rank: 1 })
			.lean<{ rank: number; userId: mongoose.Types.ObjectId }[]>(),
		TitleGrantModel.find({ key: { $in: keys } }, { userId: 1 }).lean<
			{ userId: mongoose.Types.ObjectId }[]
		>(),
	]);
	const given = new Set(grants.map((grant) => String(grant.userId)));
	const result: SeasonTitlesResult = { failed: 0, granted: 0, season };
	for (const { rank, userId } of places) {
		if (signal?.aborted) {
			return result;
		}
		const title = seasonTitleOf(season, rank);
		if (!title || given.has(String(userId))) {
			continue;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per player, honouring the abort signal
			await ensureTitleDefinition(title);
			const grant = await ensureGrant({
				key: title.key,
				source: SEASON_TITLE_SOURCE,
				userId,
			});
			if (grant.status === "granted") {
				result.granted += 1;
			}
		} catch (error) {
			result.failed += 1;
			logEvent(
				"warn",
				{
					action: "seasons.title_failed",
					key: title.key,
					userId: String(userId),
				},
				error
			);
		}
	}
	if (result.failed === 0) {
		await writeMarker(seasonTitlesMarker(season), result.granted);
	}
	return result;
}

/** Hand out the titles of every paid season that has not had them yet. */
export async function grantSeasonTitles(
	opts: { signal?: AbortSignal } = {}
): Promise<SeasonTitlesResult[]> {
	const seasons = await SeasonModel.find(
		{ rewardsPaidAt: { $type: "date" }, status: "frozen" },
		{ _id: 0, number: 1 }
	)
		.sort({ number: 1 })
		.lean<{ number: number }[]>();
	const results: SeasonTitlesResult[] = [];
	for (const { number } of seasons) {
		// biome-ignore lint/performance/noAwaitInLoops: seasons in order
		if (opts.signal?.aborted || (await hasMarker(seasonTitlesMarker(number)))) {
			continue;
		}
		results.push(await grantTitlesOf(number, opts.signal));
	}
	return results;
}
