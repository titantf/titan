import type { SupplyPage } from "@hype/contracts/supply";
import type { Metadata } from "next";

import { itemParam } from "@/components/items/share/shared-item";
import { SupplyMerchant } from "@/components/merchants/merchants";
import { SupplyView } from "@/components/supply/supply-view";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Limited goods sold by Titan itself: a daily drop of rare items the shop never sells, and crates that arrive at their delivery time.",
	path: "/supply",
	title: "Supply Store",
});

export default async function SupplyStorePage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const [initial, query] = await Promise.all([
		apiGetOrNull<SupplyPage>("/api/commerce/supply").catch(() => null),
		searchParams,
	]);
	return (
		<>
			<SupplyMerchant />
			<SupplyView initial={initial ?? undefined} item={itemParam(query)} />
		</>
	);
}
