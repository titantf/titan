import type { SupplyPage } from "@hype/contracts/supply";
import type { Metadata } from "next";

import { SupplyView } from "@/components/supply/supply-view";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Limited goods sold by Titan itself. Order now, the crate arrives at its delivery time.",
	title: "Supply Store",
};

export default async function SupplyStorePage() {
	const initial = await apiGetOrNull<SupplyPage>("/api/commerce/supply").catch(
		() => null
	);
	return <SupplyView initial={initial ?? undefined} />;
}
