import type { Metadata } from "next";

import { PlusView } from "@/components/commerce/plus-view";
import type { PlusPage } from "@/components/commerce/types";
import { BRAND_CARD_STILLS } from "@/components/items/brand-cards/spec";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"titan.tf runs on Titan+ subscriptions, not donations. Subscribers keep the servers running and get perks in game and on the website.",
	openGraph: { images: [BRAND_CARD_STILLS.plus] },
	title: "Titan+",
};

export default async function PlusPageRoute() {
	const initial = await apiGetOrNull<PlusPage>("/api/commerce/plus").catch(
		() => null
	);
	return <PlusView initial={initial} />;
}
