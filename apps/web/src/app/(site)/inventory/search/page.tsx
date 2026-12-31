import type { Metadata } from "next";

import { UserSearch } from "@/components/inventory/user-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { messagesFor } from "@/i18n/server";
import { translate } from "@/i18n/translate";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"Find a player by name, user ID or Steam ID and open their inventory on titan.tf.",
	path: "/inventory/search",
	title: "Search inventories",
});

export default async function InventorySearchPage() {
	const messages = await messagesFor("inventory");
	const t = (text: string) => translate(messages, text);
	return (
		<PageContainer>
			<PageHeader
				description={t(
					"Find a player by user ID, Steam ID (any format) or profile name."
				)}
				title={t("Search inventories")}
			/>
			<UserSearch basePath="/inventory" />
		</PageContainer>
	);
}
