import type { Metadata } from "next";

import { CommandsTable } from "@/components/servers/commands-table";
import type { CommandItem } from "@/components/servers/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { searchQueryOf } from "@/lib/search-query";

export const metadata: Metadata = {
	description: "Every chat command available on our game servers.",
	title: "Commands",
};

export default async function CommandsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const [{ items }, params] = await Promise.all([
		apiGet<{ items: CommandItem[] }>("/api/servers/commands"),
		searchParams,
	]);
	return (
		<PageContainer>
			<PageHeader
				description="Every chat command available on our game servers."
				title="Commands"
			/>
			<CommandsTable items={items} query={searchQueryOf(params)} />
		</PageContainer>
	);
}
