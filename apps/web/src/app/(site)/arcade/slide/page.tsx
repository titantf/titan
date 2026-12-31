import type { SlideView } from "@hype/contracts/solo";
import type { Metadata } from "next";
import { Suspense } from "react";

import { SlideGame } from "@/components/casino/solo/slide-game";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Play Slide with lucky coins earned on Titan's TF2 servers: pick a target from 1.01x to 100x and win it when the reel gets that far. Every round is provably fair.",
	path: "/arcade/slide",
	title: "Slide",
});

export default async function SlidePage() {
	const initial = await apiGetOrNull<SlideView>("/api/casino/slide");
	// The game reads its table from the URL.
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Slide", path: "/arcade/slide" },
				])}
			/>
			<Suspense>
				<SlideGame initial={initial} />
			</Suspense>
		</>
	);
}
