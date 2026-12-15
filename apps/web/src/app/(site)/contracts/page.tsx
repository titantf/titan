// The contracts hub: jobs, side contracts, class contracts and quests in one
// place (`GET /api/progression/hub`). Visitors see the job board. The quest
// pool (every quest that can drop) is its second view, `?view=pool`; the old
// /quests page redirects there.
import type { ContractsHub } from "@hype/contracts/contracts-hub";
import type { Metadata } from "next";

import { ContractsHeader } from "@/components/contracts-hub/contracts-header";
import { ContractsHubPage } from "@/components/contracts-hub/contracts-hub-page";
import { filterFromParams } from "@/components/contracts-hub/hub-url";
import { QuestPool } from "@/components/contracts-hub/quest-pool";
import type { QuestsResponse } from "@/components/progression/types";
import { PageContainer } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import {
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";

interface Props {
	searchParams: Promise<PageSearchParams>;
}

const isPool = (params: PageSearchParams) => paramOf(params, "view") === "pool";

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	return isPool(await searchParams)
		? {
				description: "Every quest that can drop while you play on Titan.",
				title: "Quest pool",
			}
		: {
				description:
					"Your jobs, side contracts, class contracts and quests: time left, progress and rewards, claimed right here.",
				title: "Contracts",
			};
}

export default async function ContractsPage({ searchParams }: Props) {
	const params = await searchParams;
	if (isPool(params)) {
		const quests = await apiGet<QuestsResponse>("/api/progression/quests");
		return (
			<PageContainer>
				<ContractsHeader view="pool" />
				<QuestPool query={searchQueryOf(params)} quests={quests} />
			</PageContainer>
		);
	}
	const hub = await apiGet<ContractsHub>("/api/progression/hub");
	return (
		<ContractsHubPage initial={hub} initialFilter={filterFromParams(params)} />
	);
}
