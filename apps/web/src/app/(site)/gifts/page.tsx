import type { Metadata } from "next";

import { GiftShopView } from "@/components/commerce/gift-shop-view";
import type { GiftShop } from "@/components/commerce/types";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description: "Send Titan+ passes and gift cards to friends.",
	title: "Gift Shop",
};

const STEAMID64_RE = /^\d{17}$/u;

export default async function GiftsPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const [initial, query] = await Promise.all([
		apiGetOrNull<GiftShop>("/api/commerce/gifts").catch(() => null),
		searchParams,
	]);
	// "Send a gift" links from a birthday: /gifts?to=<steamId>&occasion=birthday
	const to =
		typeof query.to === "string" && STEAMID64_RE.test(query.to)
			? query.to
			: undefined;
	return (
		<GiftShopView
			initial={initial ?? undefined}
			occasion={query.occasion === "birthday" ? "birthday" : undefined}
			to={to}
		/>
	);
}
