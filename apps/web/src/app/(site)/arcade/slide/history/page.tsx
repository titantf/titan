import type { Metadata } from "next";
import { Suspense } from "react";

import { SoloHistory } from "@/components/casino/solo/solo-history";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Rounds of Slide on Titan: the target, where the reel stopped, how many lucky coins were bet and what they paid.",
	path: "/arcade/slide/history",
	title: "Slide history",
});

export default function SlideHistoryPage() {
	// The history reads which rounds to show from the URL.
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Slide", path: "/arcade/slide" },
					{ name: "History", path: "/arcade/slide/history" },
				])}
			/>
			<Suspense>
				<SoloHistory game="slide" />
			</Suspense>
		</>
	);
}
