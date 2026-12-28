import { Button } from "@hype/ui/components/button";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { docsUrl } from "@/components/core/docs-link";
import { prettyMap } from "@/components/servers/rotation-model";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { SignInLink } from "@/components/site/sign-in-link";
import { CHESTS_ABOUT } from "@/components/stats/mission-book/book-text";
import { loadMissions } from "@/components/stats/mission-list/load-missions";
import { MissionsBrowser } from "@/components/stats/mission-list/missions-browser";
import { MissionPages } from "@/components/stats/mission-pages";
import { MISSIONS_PATH, missionMapHref } from "@/components/stats/mission-path";
import { MissionServers } from "@/components/stats/mission-servers";
import { collectionHref } from "@/config/collection-views";
import { type PageSearchParams, paramOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

const TITLE = "MvM missions";

interface Props {
	searchParams: Promise<PageSearchParams>;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const map = paramOf(await searchParams, "map").trim();
	if (map) {
		return pageMetadata({
			description: `The Mann vs. Machine missions of ${prettyMap(map)} on Titan's Team Fortress 2 servers, with their best times.`,
			path: missionMapHref(map),
			title: `${prettyMap(map)}: ${TITLE}`,
		});
	}
	return pageMetadata({
		description:
			"Every MvM mission played on Titan with its fastest team, and your own stars, times and chests on each.",
		path: MISSIONS_PATH,
		title: TITLE,
	});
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
				title={TITLE}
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
