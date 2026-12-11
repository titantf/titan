import type { Metadata } from "next";

import { LawModulesTable } from "@/components/challenges/law-modules-table";
import type { LawModuleRow } from "@/components/challenges/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { searchQueryOf } from "@/lib/search-query";

export const metadata: Metadata = {
	description: "Titan LAW modules used by challenges to track progress.",
	title: "LAW Modules",
};

export default async function LawModulesPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const [{ items }, params] = await Promise.all([
		apiGet<{ items: LawModuleRow[] }>("/api/challenges/law-modules"),
		searchParams,
	]);
	return (
		<PageContainer>
			<PageHeader
				description="Tracking modules challenges use to detect progress in-game, with their special parameters."
				title="Titan LAW Modules"
			/>
			<LawModulesTable modules={items} query={searchQueryOf(params)} />
		</PageContainer>
	);
}
