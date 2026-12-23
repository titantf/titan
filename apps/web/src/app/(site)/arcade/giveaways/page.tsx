import type { Metadata } from "next";

import { GiveawaysLobby } from "@/components/casino/giveaways-lobby";
import type { GiveawayRow } from "@/components/casino/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SectionVisit } from "@/components/site/section-visit";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Item giveaways hosted by Titan players: join an active one before it ends, see the host, items, value and entries, or host your own from your TF2 inventory.",
	path: "/arcade/giveaways",
	title: "Giveaways",
});

export default async function GiveawaysPage() {
	const initial = await apiGetOrNull<{ items: GiveawayRow[] }>(
		"/api/casino/giveaways"
	);
	return (
		<PageContainer className="space-y-4">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Giveaways", path: "/arcade/giveaways" },
				])}
			/>
			<PageHeader
				description="Host a giveaway with items from your inventory, or join someone else's."
				title="Giveaways"
			/>
			<SectionVisit section="giveaways">
				<GiveawaysLobby initial={initial?.items ?? null} />
			</SectionVisit>
		</PageContainer>
	);
}
