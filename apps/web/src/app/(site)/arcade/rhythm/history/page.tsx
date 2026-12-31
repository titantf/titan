import type { Metadata } from "next";
import { Suspense } from "react";

import { RhythmHistory } from "@/components/casino/rhythm/rhythm-history";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Your rounds of Hold the Beat on Titan: the score, the lucky coins and how early or late every single hit was.",
	// A player's own rounds, not everybody's.
	noindex: true,
	path: "/arcade/rhythm/history",
	title: "Hold the Beat history",
});

export default function RhythmHistoryPage() {
	// The history reads which rounds to show from the URL.
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Hold the Beat", path: "/arcade/rhythm" },
					{ name: "History", path: "/arcade/rhythm/history" },
				])}
			/>
			<Suspense>
				<RhythmHistory />
			</Suspense>
		</>
	);
}
