import type { MinesView } from "@hype/contracts/solo";
import type { Metadata } from "next";
import { Suspense } from "react";

import { MinesGame } from "@/components/casino/solo/mines-game";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Play Mines with lucky coins earned on Titan's TF2 servers: pick how many of the 25 tiles are mines, find the gems and cash out in time. Every round is provably fair.",
	path: "/arcade/mines",
	title: "Mines",
});

export default async function MinesPage() {
	const initial = await apiGetOrNull<MinesView>("/api/casino/mines");
	// The game reads its table from the URL.
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Mines", path: "/arcade/mines" },
				])}
			/>
			<Suspense>
				<MinesGame initial={initial} />
			</Suspense>
		</>
	);
}
