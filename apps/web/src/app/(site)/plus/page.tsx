import type { Metadata } from "next";

import { PlusView } from "@/components/commerce/plus-view";
import type { PlusPage } from "@/components/commerce/types";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description: "Subscribe to our donation based programme for great perks!",
	title: "Titan Plus",
};

export default async function PlusPageRoute() {
	const initial = await apiGetOrNull<PlusPage>("/api/commerce/plus").catch(
		() => null
	);
	return <PlusView initial={initial} />;
}
