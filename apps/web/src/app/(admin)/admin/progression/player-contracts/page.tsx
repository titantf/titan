// Staff review of player jobs (paid contracts designed by players).
import type { PlayerContractQueue } from "@hype/contracts/player-contract-rules";
import { PLAYER_CONTRACT_QUEUES } from "@hype/contracts/player-contract-rules";
import type { PlayerContractQueuePage } from "@hype/contracts/player-contracts";
import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { PlayerContractQueueView } from "@/components/player-contracts/admin-queue";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Player jobs" };

const PATH = "/admin/progression/player-contracts";
const PAGE_RE = /^\d{1,4}$/u;

export default async function PlayerJobsAdminPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	await requireAdminRole("mod", PATH);
	const params = await searchParams;
	const tab = (PLAYER_CONTRACT_QUEUES as readonly string[]).includes(
		String(params.tab)
	)
		? (params.tab as PlayerContractQueue)
		: "pending";
	const page = PAGE_RE.test(String(params.page)) ? String(params.page) : "1";
	const data = await apiGetForPage<PlayerContractQueuePage>(
		"/api/player-contracts/admin/queue",
		{ page, tab },
		{ callbackURL: PATH }
	);
	return (
		<PageContainer>
			<PageHeader
				description="Jobs players designed and paid for. New authors wait here; unreviewed jobs are refunded after 72 hours."
				title="Player jobs"
			/>
			<PlayerContractQueueView data={data} tab={tab} />
		</PageContainer>
	);
}
