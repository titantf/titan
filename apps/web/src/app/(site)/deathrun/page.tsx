import type { DeathrunRecordList } from "@hype/contracts/deathrun";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata } from "next";

import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { DeathrunFilters } from "@/components/stats/deathrun-filters";
import { DeathrunList } from "@/components/stats/deathrun-list";
import {
	DEATHRUN_PATH,
	type DeathrunView,
	deathrunHref,
	deathrunQuery,
	deathrunView,
	isNarrowed,
} from "@/components/stats/deathrun-records";
import { ownDeathrun } from "@/components/stats/load-deathrun";
import { PageLinks } from "@/components/support/page-links";
import { apiGetPublicForPage } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"The fastest runners on every Deathrun map of Titan: find a time by player, map, weapons or server.",
	path: DEATHRUN_PATH,
	title: "Deathrun records",
});

/** Own times above the list; the rest is one filter away. */
const OWN_ROWS = 3;

const HEADING = "mb-2 font-display font-extrabold text-xl uppercase";

function Runs({
	list: { items, page, pages },
	me,
	view,
}: {
	list: DeathrunRecordList;
	me: string | null;
	view: DeathrunView;
}) {
	if (items.length > 0) {
		return (
			<div className="space-y-4">
				<DeathrunList me={me} records={items} showMap={!view.map} />
				<PageLinks
					page={page}
					pages={pages}
					pathname={DEATHRUN_PATH}
					query={deathrunQuery({ ...view, page: 1 })}
				/>
			</div>
		);
	}
	if (isNarrowed(view)) {
		return <NoMatches clearHref={DEATHRUN_PATH} query={view.q} what="runs" />;
	}
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>Nobody has finished a map yet</EmptyTitle>
				<EmptyDescription>
					Reach the end of a Deathrun map alive on a Titan server and your time
					is the first one here.
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

/** The best time of each runner on each Deathrun map (#4164). */
export default async function DeathrunPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const view = deathrunView(await searchParams);
	const [list, { me, own }] = await Promise.all([
		apiGetPublicForPage<DeathrunRecordList>(
			"/api/stats/leaderboards/deathrun",
			deathrunQuery(view)
		),
		ownDeathrun(view),
	]);
	const showsOwn = own.length > 0 && !view.q && list.page === 1;
	return (
		<>
			<PageHeader
				description="The best time of each runner on every Deathrun map, from the moment the runners are let go to the end of the course. Free runs and x10 or x1000 weapons have places of their own."
				title="Deathrun records"
			/>
			<RememberedList
				choices="map runs group server sort"
				name="board-deathrun"
			>
				<div className="mb-4 space-y-2">
					<DeathrunFilters
						maps={list.maps}
						servers={list.servers}
						view={view}
					/>
					<SearchSummary
						clearHref={deathrunHref({ ...view, page: 1, q: "" })}
						count={list.total}
						noun={["run", "runs"]}
						query={view.q}
					/>
				</div>
				{showsOwn ? (
					<section aria-labelledby="deathrun-own" className="mb-6">
						<h2 className={HEADING} id="deathrun-own">
							Your best times
						</h2>
						<DeathrunList
							records={own.slice(0, OWN_ROWS)}
							showMap={!view.map}
							showPlayer={false}
						/>
					</section>
				) : null}
				{showsOwn ? <h2 className={HEADING}>Everybody</h2> : null}
				<Runs list={list} me={me} view={view} />
			</RememberedList>
		</>
	);
}
