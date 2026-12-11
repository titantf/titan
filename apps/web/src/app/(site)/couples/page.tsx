import type { CouplesResponse } from "@hype/contracts/chat";
import { COUPLE_SORT_OPTIONS } from "@hype/contracts/chat-lists";
import { pickOption } from "@hype/contracts/list-options";
import { searchWords } from "@hype/contracts/search-words";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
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
import type { Metadata } from "next";
import Link from "next/link";
import { AuthorAvatar, AuthorName } from "@/components/chat/author";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { formatNumber, timeAgo } from "@/lib/format";
import type { PageSearchParams } from "@/lib/search-query";
import { listHref, paramOf, searchQueryOf } from "@/lib/search-query";

export const metadata: Metadata = {
	description: "Meet the top couples.",
	title: "Couples",
};

const PAGE_SIZE = 100;

function CouplesTable({ items }: { items: CouplesResponse["items"] }) {
	return (
		<div className="overflow-x-auto rounded-lg border">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="w-12">#</TableHead>
						<TableHead>Couple</TableHead>
						<TableHead className="text-right">Score</TableHead>
						<TableHead className="text-right">Since</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((couple) => {
						const [a, b] = couple.partners;
						return (
							<TableRow key={couple.id}>
								<TableCell className="font-mono text-muted-foreground tabular-nums">
									{couple.rank}
								</TableCell>
								<TableCell>
									<div className="flex items-center gap-3">
										<div className="flex items-center gap-1.5">
											<AuthorAvatar author={a} />
											<HeartIcon className="size-3.5 fill-current" />
											<AuthorAvatar author={b} />
										</div>
										<span className="min-w-0 truncate">
											<AuthorName author={a} />
											<span className="text-muted-foreground"> & </span>
											<AuthorName author={b} />
										</span>
									</div>
								</TableCell>
								<TableCell className="text-right font-mono tabular-nums">
									{formatNumber(couple.score)}
								</TableCell>
								<TableCell className="text-right">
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

export default async function CouplesPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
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
		{ callbackURL: "/couples" }
	);
	let list = <CouplesTable items={data.items} />;
	if (data.items.length === 0) {
		list = searching ? (
			<NoMatches clearHref="/couples" query={q} what="couples" />
		) : (
			<Empty className="border border-dashed">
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
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/leaderboards" />}
							size="sm"
							variant="outline"
						>
							Overall leaderboards
						</Button>
						<Button
							nativeButton={false}
							render={<a href="/activity" />}
							size="sm"
							variant="outline"
						>
							Activity leaderboards
						</Button>
					</>
				}
				description="Married couples ranked by their shared score."
				title="Couple leaderboards"
			/>
			<Alert className="mb-4">
				<HeartIcon />
				<AlertDescription>
					Score is earned when either one of the two partners eliminates
					players.
				</AlertDescription>
			</Alert>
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
					clearHref="/couples"
					count={data.total}
					noun={["couple", "couples"]}
					query={searching ? q : ""}
				/>
			</div>
			{list}
			{data.pages > 1 ? (
				<div className="mt-3 flex items-center justify-end gap-2 text-sm">
					<span className="text-muted-foreground">
						Page {data.page} of {data.pages}
					</span>
					{data.page > 1 ? (
						<Button
							nativeButton={false}
							render={
								<Link
									href={listHref("/couples", {
										...view,
										page: data.page - 1 > 1 ? data.page - 1 : undefined,
									})}
								/>
							}
							size="sm"
							variant="outline"
						>
							Previous
						</Button>
					) : null}
					{data.page < data.pages ? (
						<Button
							nativeButton={false}
							render={
								<Link
									href={listHref("/couples", { ...view, page: data.page + 1 })}
								/>
							}
							size="sm"
							variant="outline"
						>
							Next
						</Button>
					) : null}
				</div>
			) : null}
		</PageContainer>
	);
}
