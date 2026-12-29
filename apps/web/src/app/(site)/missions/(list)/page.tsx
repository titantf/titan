import { Button } from "@hype/ui/components/button";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { docsUrl } from "@/components/core/docs-link";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { SignInLink } from "@/components/site/sign-in-link";
import { CHESTS_ABOUT } from "@/components/stats/mission-book/book-text";
import { loadMissions } from "@/components/stats/mission-list/load-missions";
import { MissionsBrowser } from "@/components/stats/mission-list/missions-browser";
import {
	MISSIONS_TITLE,
	missionsSeo,
} from "@/components/stats/mission-list/missions-seo";
import { MissionPages } from "@/components/stats/mission-pages";
import { MISSIONS_PATH } from "@/components/stats/mission-path";
import { MissionServers } from "@/components/stats/mission-servers";
import { collectionHref } from "@/config/collection-views";
import { type PageSearchParams, paramOf } from "@/lib/search-query";
import { getMe } from "@/lib/session";

interface Props {
	searchParams: Promise<PageSearchParams>;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const map = paramOf(await searchParams, "map").trim();
	return missionsSeo(map ? await loadMissions({ map }, null) : null);
}

/** What the page is, and what the viewer gets from it. */
function About({ signedIn }: { signedIn: boolean }) {
	return (
		<>
			Every mission with its best time and stars.{" "}
			{signedIn ? (
				CHESTS_ABOUT
			) : (
				<>
					<SignInLink
						callbackURL={MISSIONS_PATH}
						className="underline underline-offset-2"
					>
						Sign in
					</SignInLink>{" "}
					to see your own stars, times and chests.
				</>
			)}{" "}
			<Link
				className="underline underline-offset-2"
				href={docsUrl("community/leaderboards") as Route}
			>
				Which runs count
			</Link>
		</>
	);
}

/** /missions: every MvM mission, its record and your progress (#4160). */
export default async function MissionsPage({ searchParams }: Props) {
	const steamId = (await getMe())?.profile?.steamId ?? null;
	const data = await loadMissions(await searchParams, steamId);
	return (
		<>
			<PageHeader
				actions={
					steamId ? (
						<Button
							nativeButton={false}
							render={<Link href={collectionHref("book") as Route} />}
							size="sm"
							variant="outline"
						>
							Collection Book
						</Button>
					) : null
				}
				description={<About signedIn={steamId !== null} />}
				title={MISSIONS_TITLE}
			/>
			<MissionPages shown="missions" />
			<div className="space-y-8">
				<RememberedList
					choices="sort group map mode tier waves records yours live"
					name="mvm-missions"
					notKept="map live"
				>
					<MissionsBrowser data={data} />
				</RememberedList>
				{data.state.map ? <MissionServers map={data.state.map} /> : null}
			</div>
		</>
	);
}
