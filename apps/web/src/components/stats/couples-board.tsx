import type { CouplesResponse } from "@hype/contracts/chat";
import { COUPLE_SORT_OPTIONS } from "@hype/contracts/chat-lists";
import { pickOption } from "@hype/contracts/list-options";
import { searchWords } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { HeartIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import {
	AuthorAvatar,
	AuthorName,
	LevelPill,
	RoleBadge,
} from "@/components/chat/author";
import { Num } from "@/components/core/num";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { formatNumberFull, timeAgo } from "@/lib/format";
import {
	listHref,
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";

/**
 * The Couples tab of /leaderboards (`?tab=couples`), which took over the old
 * /couples page (that URL now redirects here, next.config.ts).
 */
export const COUPLES_TAB = "couples";
export const COUPLES_HREF = "/leaderboards?tab=couples" as Route;

const BASE = "/leaderboards";
const PAGE_SIZE = 100;

/** This tab's URL with these list params (search, order, page). */
const couplesHref = (
	params: Readonly<Record<string, string | number | undefined>>
) => listHref(BASE, { tab: COUPLES_TAB, ...params }) as Route;

export const couplesMetadata = {
	description: "Meet the top couples.",
	title: "Couple leaderboards",
};

/** Time played together: "12 h", or "45 min" under an hour, "-" for none. */
export function togetherLabel(seconds: number | undefined): string {
	const s = Math.max(0, Math.floor(seconds ?? 0));
	if (s < 60) {
		return "-";
	}
	return s < 3600
		? `${Math.floor(s / 60)} min`
		: `${formatNumberFull(Math.floor(s / 3600))} h`;
}

function CouplesTable({ items }: { items: CouplesResponse["items"] }) {
	return (
		<div className="overflow-x-auto rounded-lg bg-card">
			<Table className="text-[13px]">
				<caption className="sr-only">Couple leaderboard</caption>
				<TableHeader>
					<TableRow className="hover:bg-transparent">
						<TableHead className="w-8 text-right">#</TableHead>
						<TableHead>Couple</TableHead>
						<TableHead className="text-right">Score</TableHead>
						<TableHead
							className="hidden text-right md:table-cell"
							title="Time both partners played on the same server"
						>
							Together
						</TableHead>
						<TableHead className="hidden text-right sm:table-cell">
							Since
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((couple) => {
						const [a, b] = couple.partners;
						return (
							<TableRow key={couple.id}>
								<TableCell className="text-right text-muted-foreground tabular-nums">
									<Num value={couple.rank} />
								</TableCell>
								<TableCell>
									<div className="flex items-center gap-3">
										<div className="flex shrink-0 items-center gap-1.5">
											<AuthorAvatar author={a} />
											<HeartIcon
												aria-hidden
												className="size-3.5 fill-current text-brand"
											/>
											<AuthorAvatar author={b} />
										</div>
										<span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
											<AuthorName author={a} />
											<RoleBadge badge={a.badge} />
											<LevelPill author={a} />
											<span className="text-muted-foreground">&</span>
											<AuthorName author={b} />
											<RoleBadge badge={b.badge} />
											<LevelPill author={b} />
										</span>
									</div>
								</TableCell>
								<TableCell className="text-right tabular-nums">
									<Num value={couple.score} />
								</TableCell>
								<TableCell className="hidden whitespace-nowrap text-right text-muted-foreground tabular-nums md:table-cell">
									{togetherLabel(couple.seconds)}
								</TableCell>
								<TableCell className="hidden whitespace-nowrap text-right sm:table-cell">
									<time
										className="text-muted-foreground"
										dateTime={couple.since}
										title={new Date(couple.since).toUTCString()}
									>
										{timeAgo(couple.since)}
									</time>
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
		</div>
	);
}

/** Married couples ranked by their shared score: search, order and pages. */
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
	const data = await apiGetForPage<CouplesResponse>(
		"/api/chat/couples",
		{ ...view, limit: PAGE_SIZE, page: Math.min(page, 10_000) },
		{ callbackURL: COUPLES_HREF }
	);
	let list = <CouplesTable items={data.items} />;
	if (data.items.length === 0) {
		list = searching ? (
			<NoMatches clearHref={COUPLES_HREF} query={q} what="couples" />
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
			<div className="mb-4 space-y-2">
				<ListToolbar
					search={
						<ListSearch
							hidden={{ tab: COUPLES_TAB }}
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
					clearHref={COUPLES_HREF}
					count={data.total}
					noun={["couple", "couples"]}
					query={searching ? q : ""}
				/>
			</div>
			{list}
			{data.pages > 1 ? (
				<nav
					aria-label="Pages"
					className="mt-3 flex items-center justify-end gap-2 text-sm"
				>
					<span className="text-muted-foreground tabular-nums">
						Page <Num value={data.page} /> of <Num value={data.pages} />
					</span>
					{data.page > 1 ? (
						<Button
							nativeButton={false}
							render={
								<Link
									href={couplesHref({
										...view,
										page: data.page - 1 > 1 ? data.page - 1 : undefined,
									})}
								/>
							}
							size="sm"
							variant="secondary"
						>
							Previous
						</Button>
					) : null}
					{data.page < data.pages ? (
						<Button
							nativeButton={false}
							render={
								<Link href={couplesHref({ ...view, page: data.page + 1 })} />
							}
							size="sm"
							variant="secondary"
						>
							Next
						</Button>
					) : null}
				</nav>
			) : null}
		</>
	);
}
