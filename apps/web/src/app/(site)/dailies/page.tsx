// Legacy: the "Daily Tasks" modal (home.php / forum.php) + collect_daily*.php.
import { isMinor } from "@hype/contracts/age";
import type { DailyGamesResponse } from "@hype/contracts/daily-games/types";
import type { Metadata } from "next";

import { ContractsTabs } from "@/components/contracts-hub/contracts-header";
import { DailyCoinCard } from "@/components/daily-games/daily-coin-card";
import { type CoinStatus, coinStatus } from "@/components/daily-games/status";
import { Dailies, type PlayStreak } from "@/components/progression/dailies";
import { QuoteOfTheDay } from "@/components/progression/quote-of-the-day";
import type { DailiesState } from "@/components/progression/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { buildGraph } from "@/components/social/activity-graph/graph-model";
import type { ProfileActivity } from "@/components/social/types";
import { apiGet, apiGetForPage } from "@/lib/api";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";
import type { Me } from "@/lib/types";

export const metadata: Metadata = privateMetadata({
	description:
		"New tasks every day on the Titan servers and the website. Complete them to earn gems.",
	path: "/dailies",
	title: "Daily tasks",
});

/** The viewer's play streak: days in a row from their year of play. */
async function loadPlayStreak(me: Me): Promise<PlayStreak | null> {
	const { profile } = me;
	if (!profile) {
		return null;
	}
	const activity = await apiGet<ProfileActivity>(
		`/api/social/profiles/${profile.steamId}/activity`
	).catch(() => null);
	if (!activity) {
		return null;
	}
	return {
		author: { avatar: profile.avatar, name: profile.name, plus: me.plus },
		days: buildGraph(activity, "hours").currentStreak,
		steamId: profile.steamId,
	};
}

/**
 * Today's coin for Daily Games. Null for a player under 18, whom the game is
 * not open to, and when it cannot be read: the tasks do not wait for it.
 */
async function loadCoin(me: Me): Promise<CoinStatus | null> {
	if (isMinor(me.age?.bracket)) {
		return null;
	}
	const daily = await apiGet<DailyGamesResponse>("/api/arcade/daily").catch(
		() => null
	);
	return daily?.state ? coinStatus(daily.state, Date.now()) : null;
}

export default async function DailiesPage() {
	const me = await getMe();
	const [initial, playStreak, coin] = me
		? await Promise.all([
				apiGetForPage<DailiesState>("/api/progression/dailies", undefined, {
					callbackURL: "/dailies",
				}),
				loadPlayStreak(me),
				loadCoin(me),
			])
		: [null, null, null];
	return (
		<PageContainer>
			<ContractsTabs view="dailies" />
			<PageHeader
				description="Complete tasks every day to earn gems."
				title="Daily tasks"
			/>
			{initial?.quote ? <QuoteOfTheDay quote={initial.quote} /> : null}
			{coin ? (
				<div className="mb-4">
					<DailyCoinCard status={coin} />
				</div>
			) : null}
			{initial ? (
				<Dailies initial={initial} playStreak={playStreak} />
			) : (
				<SignInRequired
					callbackURL="/dailies"
					description="Sign in to complete daily tasks and earn gems."
					title="Sign in to collect daily rewards"
				/>
			)}
		</PageContainer>
	);
}
