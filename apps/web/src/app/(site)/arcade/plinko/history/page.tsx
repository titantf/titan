import type { Metadata } from "next";
import { Suspense } from "react";

import { SoloHistory } from "@/components/casino/solo/solo-history";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Rounds of Plinko on Titan: the risk, what the slot paid, how many lucky coins were bet and how many came back.",
	path: "/arcade/plinko/history",
	title: "Plinko history",
});

export default function PlinkoHistoryPage() {
	// The history reads which rounds to show from the URL.
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Plinko", path: "/arcade/plinko" },
					{ name: "History", path: "/arcade/plinko/history" },
				])}
			/>
			<Suspense>
				<SoloHistory game="plinko" />
			</Suspense>
		</>
	);
}
