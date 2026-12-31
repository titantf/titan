// Staff review of player bounties (paid contracts designed by players).
import { pickOption } from "@hype/contracts/list-options";
import type { PlayerContractQueue } from "@hype/contracts/player-contract-rules";
import type { PlayerContractQueuePage } from "@hype/contracts/player-contracts";
import { BOUNTY_QUEUE_SORTS } from "@hype/contracts/staff-list-options";

import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { BOUNTY_QUEUE_PAGES } from "@/config/admin-tab-pages";
import { apiGetForPage } from "@/lib/api";
import { type PageSearchParams, paramOf } from "@/lib/search-query";

import { PlayerContractQueueView } from "./admin-queue";

const PAGE_RE = /^\d{1,4}$/;

/** The staff queue of player bounties (`?q&sort&page`), one page per tab. */
export async function BountyQueueRoute({
	searchParams,
	tab,
}: {
	searchParams: Promise<PageSearchParams>;
	tab: PlayerContractQueue;
}) {
	const { path } = BOUNTY_QUEUE_PAGES[tab];
	const me = await requireAdminRole("mod", path);
	const params = await searchParams;
	const asked = paramOf(params, "page");
	const page = PAGE_RE.test(asked) ? asked : "1";
	const q = paramOf(params, "q").trim().slice(0, 500);
	const sort = pickOption(paramOf(params, "sort"), BOUNTY_QUEUE_SORTS, "queue");
	const data = await apiGetForPage<PlayerContractQueuePage>(
		"/api/player-contracts/admin/queue",
		{ page, q, sort, tab },
		{ callbackURL: path }
	);
	return (
		<PageContainer>
			<PageHeader
				description="Contracts players designed and paid for. Unreviewed ones are refunded after 72 hours."
				title="Player bounties"
			/>
			<PlayerContractQueueView
				data={data}
				q={q}
				sort={sort}
				tab={tab}
				viewerSteamId={me.user.steamId ?? me.profile?.steamId ?? null}
			/>
		</PageContainer>
	);
}
