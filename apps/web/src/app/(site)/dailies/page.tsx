// Legacy: the "Daily Tasks" modal (home.php / forum.php) + collect_daily*.php.
import type { Metadata } from "next";

import { ContractsTabs } from "@/components/contracts-hub/contracts-header";
import { Dailies, type PlayStreak } from "@/components/progression/dailies";
import type { DailiesState } from "@/components/progression/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { buildGraph } from "@/components/social/activity-graph/graph-model";
import type { ProfileActivity } from "@/components/social/types";
import { apiGet, apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";
import type { Me } from "@/lib/types";

export const metadata: Metadata = {
	description: "Complete daily tasks to earn gems.",
	title: "Daily Tasks",
};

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

export default async function DailiesPage() {
	const me = await getMe();
	const [initial, playStreak] = me
		? await Promise.all([
				apiGetForPage<DailiesState>("/api/progression/dailies", undefined, {
					callbackURL: "/dailies",
				}),
				loadPlayStreak(me),
			])
		: [null, null];
	return (
		<PageContainer>
			<ContractsTabs view="dailies" />
			<PageHeader
				description="Complete tasks every day to earn gems."
				title="Daily tasks"
			/>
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
