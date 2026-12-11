import type { Metadata } from "next";

import { UserSearch } from "@/components/inventory/user-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Search inventories" };

export default function InventorySearchPage() {
	return (
		<PageContainer>
			<PageHeader
				description="Find a player by user ID, Steam ID (any format) or profile name."
				title="Search inventories"
			/>
			<UserSearch basePath="/inventory" />
		</PageContainer>
	);
}
