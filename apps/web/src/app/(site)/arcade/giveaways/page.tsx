import type { Metadata } from "next";

import { GiveawaysLobby } from "@/components/casino/giveaways-lobby";
import type { GiveawayRow } from "@/components/casino/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Giveaways" };

export default async function GiveawaysPage() {
	const initial = await apiGetOrNull<{ items: GiveawayRow[] }>(
		"/api/casino/giveaways"
	);
	return (
		<PageContainer className="space-y-4">
			<PageHeader
				description="Host a giveaway with items from your inventory, or join someone else's."
				title="Giveaways"
			/>
			<GiveawaysLobby initial={initial?.items ?? null} />
		</PageContainer>
	);
}
