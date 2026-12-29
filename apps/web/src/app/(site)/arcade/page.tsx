import type { ArcadeOverview } from "@hype/contracts/arcade-overview";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { ArcadeConfirmCard } from "@/components/age/arcade-confirm-card";
import { arcadeLandingView } from "@/components/age/arcade-gate-view";
import { ArcadeSignInCard } from "@/components/age/arcade-sign-in-card";
import { FarmTeaser } from "@/components/arcade/farm/farm-teaser";
import { ArcadeLeaders } from "@/components/arcade/hub/arcade-leaders";
import {
	AllGameCards,
	GameGrid,
	OpenGameCards,
	SleighCard,
} from "@/components/arcade/hub/game-cards";
import { ArcadeOverviewProvider } from "@/components/arcade/hub/overview-provider";
import { WinningsNote } from "@/components/arcade/winnings-note";
import type { CasinoLeaderboardRow } from "@/components/casino/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SectionVisit } from "@/components/site/section-visit";
import { apiGet, apiGetPublic } from "@/lib/api";
import { getFeatureFlags } from "@/lib/feature-flags";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description:
		"Titan's arcade for TF2 players: the weekly Lottery, Break the Safe, Coinflips, Super Jackpot, giveaways, Titan Farm, The Climb and the top arcade players.",
	path: "/arcade",
	title: "Arcade",
});

const BREADCRUMBS = breadcrumbList([{ name: "Arcade", path: "/arcade" }]);

/** How every game stands now. The page also opens when it cannot be read. */
const readOverview = async (): Promise<ArcadeOverview | null> => {
	try {
		return await apiGet<ArcadeOverview>("/api/casino/overview");
	} catch (error) {
		unstable_rethrow(error);
		return null;
	}
};

export default async function ArcadePage() {
	const view = arcadeLandingView(await getMe());
	if (view === "open-games") {
		const [overview, flags] = await Promise.all([
			readOverview(),
			getFeatureFlags(),
		]);
		return (
			<PageContainer className="space-y-6">
				<JsonLd data={BREADCRUMBS} />
				<PageHeader
					description="Grow a crop on Titan Farm and climb today's tower on The Climb."
					title="Arcade"
				/>
				<FarmTeaser />
				<SectionVisit section="arcade">
					<ArcadeOverviewProvider initial={overview}>
						<GameGrid>
							{overview?.sleigh ? <SleighCard /> : null}
							<OpenGameCards flags={flags} />
						</GameGrid>
					</ArcadeOverviewProvider>
				</SectionVisit>
			</PageContainer>
		);
	}
	const [overview, leaderboard, flags] = await Promise.all([
		readOverview(),
		apiGetPublic<{ items: CasinoLeaderboardRow[] }>(
			"/api/casino/leaderboard",
			{},
			{ revalidate: 60 }
		),
		getFeatureFlags(),
	]);
	return (
		<PageContainer className="space-y-6">
			<JsonLd data={BREADCRUMBS} />
			<PageHeader
				description="Grow a crop on Titan Farm, spend lucky coins earned on the servers and host giveaways. Every game that picks a winner is provably fair."
				title="Arcade"
			/>
			<WinningsNote />
			{view === "sign-in" ? <ArcadeSignInCard /> : null}
			{view === "question" ? <ArcadeConfirmCard /> : null}
			<FarmTeaser />
			<SectionVisit section="arcade">
				<ArcadeOverviewProvider initial={overview}>
					<GameGrid>
						{overview?.sleigh ? <SleighCard /> : null}
						<AllGameCards flags={flags} />
					</GameGrid>
				</ArcadeOverviewProvider>
			</SectionVisit>

			<Card>
				<CardHeader>
					<CardTitle>Arcade leaderboards</CardTitle>
					<CardDescription>
						Top players by arcade wins, with their record.
					</CardDescription>
				</CardHeader>
				<CardContent className="px-0">
					{leaderboard.items.length === 0 ? (
						<p className="px-6 py-8 text-center text-muted-foreground text-sm">
							No wins yet.
						</p>
					) : (
						<ArcadeLeaders rows={leaderboard.items} />
					)}
				</CardContent>
			</Card>
			<div className="flex justify-end">
				<Link
					className={buttonVariants({ size: "sm", variant: "ghost" })}
					href="/leaderboards"
				>
					All leaderboards
				</Link>
			</div>
		</PageContainer>
	);
}
