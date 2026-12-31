import type { Metadata } from "next";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { CommandsTable } from "@/components/servers/commands-table";
import type { CommandItem } from "@/components/servers/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { apiGet } from "@/lib/api";
import { type PageSearchParams, searchQueryOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Every player and staff command on Titan's Team Fortress 2 servers in one table you can search: the command, its aliases and what it does.",
	path: "/commands",
	title: "Commands",
});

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
			<JsonLd
				data={breadcrumbList([{ name: "Commands", path: "/commands" }])}
			/>
			<PageHeader
				description="Every player and staff command on our game servers, read from the server plugins at each release. Type them in chat with ! or /."
				title="Commands"
			/>
			<RememberedList choices="type" name="commands">
				<CommandsTable items={items} query={searchQueryOf(params)} />
			</RememberedList>
		</PageContainer>
	);
}
