import type { CouplesResponse } from "@hype/contracts/chat";
import { COUPLE_SORT_OPTIONS } from "@hype/contracts/chat-lists";
import { pickOption } from "@hype/contracts/list-options";
import { searchWords } from "@hype/contracts/search-words";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { CouplesList } from "@/components/stats/couples-list";
import { COUPLES_HREF } from "@/config/leaderboard-pages";
import { apiGetForPage } from "@/lib/api";
import {
	listHref,
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";

const PAGE_SIZE = 100;

/** Married couples ranked by their shared score: search, order, endless. */
export async function CouplesBoard({ params }: { params: PageSearchParams }) {
	const page = Math.max(1, Math.trunc(Number(paramOf(params, "page"))) || 1);
	const q = searchQueryOf(params);
	const searching = searchWords(q).length > 0;
	const sort = pickOption(paramOf(params, "sort"), COUPLE_SORT_OPTIONS, "rank");
	// The list as shown, without its page (search and order kept).
	const view = {
		q: searching ? q : undefined,
		sort: sort === "rank" ? undefined : sort,
	};
	// "Show all" ends the search, not the order.
	const showAllHref = listHref(COUPLES_HREF, { sort: view.sort });
	const data = await apiGetForPage<CouplesResponse>(
		"/api/chat/couples",
		{ ...view, limit: PAGE_SIZE, page: Math.min(page, 10_000) },
		{ callbackURL: COUPLES_HREF }
	);
	let list = <CouplesList first={data} limit={PAGE_SIZE} view={view} />;
	if (data.items.length === 0) {
		list = searching ? (
			<NoMatches clearHref={showAllHref} query={q} what="couples" />
		) : (
			<Empty className="bg-card">
				<EmptyHeader>
					<EmptyTitle>No couples yet</EmptyTitle>
					<EmptyDescription>
						Propose to someone in-game to appear here.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<>
			<PageHeader
				description="Married couples ranked by their shared score. Score is earned when either one of the two partners eliminates players; time together counts while both play on the same server."
				title="Couple leaderboards"
			/>
			<RememberedList choices="sort" name="couples">
				<div className="mb-4 space-y-2">
					<ListToolbar
						search={
							<ListSearch
								label="Search couples"
								placeholder="Search by player name or SteamID"
							/>
						}
					>
						<ListSort
							defaultValue="rank"
							options={COUPLE_SORT_OPTIONS}
							value={sort}
						/>
					</ListToolbar>
					<SearchSummary
						clearHref={showAllHref}
						count={data.total}
						noun={["couple", "couples"]}
						query={searching ? q : ""}
					/>
				</div>
				{list}
			</RememberedList>
		</>
	);
}
