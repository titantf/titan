import type { PublicBanPage } from "@hype/contracts/public-bans";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata } from "next";
import Link from "next/link";

import { BanBoardList } from "@/components/bans/ban-board-list";
import {
	BanBoardToolbar,
	PlayerFilterChip,
} from "@/components/bans/ban-board-toolbar";
import { OwnStrikes } from "@/components/bans/own-strikes";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetPublicForPage } from "@/lib/api";
import {
	BAN_BOARD_PATH,
	type BanBoardView,
	banBoardHref,
	banBoardQuery,
	banBoardView,
} from "@/lib/ban-board";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Every ban on Titan's TF2 servers and website: who was banned, why, for how long, where, and whether the ban is still active, expired or lifted.",
	path: BAN_BOARD_PATH,
	title: "Ban Board",
});

/** Nothing on the board for this view: a page past the end, no match, or no bans at all. */
function NoBans({ view, total }: { view: BanBoardView; total: number }) {
	if (total > 0) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>This page is empty</EmptyTitle>
					<EmptyDescription>
						The list is shorter than this page number.
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<Button
						nativeButton={false}
						render={<Link href={banBoardHref(view)} />}
						size="sm"
						variant="outline"
					>
						Go to the first page
					</Button>
				</EmptyContent>
			</Empty>
		);
	}
	if (view.steamId && !view.q && view.status === "all") {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>No bans for this player</EmptyTitle>
					<EmptyDescription>
						This player has never been banned on Titan.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	if (view.q || view.steamId || view.status !== "all") {
		return <NoMatches clearHref={banBoardHref()} query={view.q} what="bans" />;
	}
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>No bans yet</EmptyTitle>
				<EmptyDescription>
					When staff ban a player on our servers or the website, the ban shows
					here.
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

/** The public Ban Board (titantf/titan#433), SourceBans style. */
export default async function BanBoardPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const view = banBoardView(await searchParams);
	const data = await apiGetPublicForPage<PublicBanPage>(
		"/api/core/bans",
		banBoardQuery(view)
	);
	const banned = data.items.find((ban) => ban.player.steamId === view.steamId);
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([{ name: "Ban Board", path: BAN_BOARD_PATH }])}
			/>
			<PageHeader
				description="Every ban on our servers and the website, newest first. Search a player by name or SteamID64."
				title="Ban Board"
			/>
			<OwnStrikes className="mb-4" />
			<div className="mb-4 space-y-2">
				<BanBoardToolbar view={view} />
				<PlayerFilterChip name={banned?.player.name} view={view} />
				<SearchSummary
					clearHref={banBoardHref({ ...view, q: "" })}
					count={data.total}
					noun={["ban", "bans"]}
					query={view.q}
				/>
			</div>
			{data.items.length === 0 ? (
				<NoBans total={data.total} view={view} />
			) : (
				<BanBoardList first={data} now={Date.now()} view={view} />
			)}
		</PageContainer>
	);
}
