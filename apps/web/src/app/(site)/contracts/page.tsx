// The contracts hub: jobs, side contracts, class contracts and quests in one
// place (`GET /api/progression/hub`). Visitors see the job board.
import type { ContractsHub } from "@hype/contracts/contracts-hub";
import type { Metadata } from "next";

import { ContractsHubPage } from "@/components/contracts-hub/contracts-hub-page";
import { filterFromParams } from "@/components/contracts-hub/hub-url";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Your jobs, side contracts, class contracts and quests: time left, progress and rewards, claimed right here.",
	title: "Contracts",
};

export default async function ContractsPage({
	searchParams,
}: {
	searchParams: Promise<{ kind?: string | string[]; show?: string | string[] }>;
}) {
	const [hub, params] = await Promise.all([
		apiGet<ContractsHub>("/api/progression/hub"),
		searchParams,
	]);
	return (
		<ContractsHubPage initial={hub} initialFilter={filterFromParams(params)} />
	);
}
