import type { Metadata } from "next";
import { Suspense } from "react";

import { SoloHistory } from "@/components/casino/solo/solo-history";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Rounds of Mines on Titan: how many mines were on the board, how many gems were found, how many lucky coins were bet and what they paid.",
	path: "/arcade/mines/history",
	title: "Mines history",
});

export default function MinesHistoryPage() {
	// The history reads which rounds to show from the URL.
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Mines", path: "/arcade/mines" },
					{ name: "History", path: "/arcade/mines/history" },
				])}
			/>
			<Suspense>
				<SoloHistory game="mines" />
			</Suspense>
		</>
	);
}
