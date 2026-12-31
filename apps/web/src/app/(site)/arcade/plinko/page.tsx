import type { PlinkoView } from "@hype/contracts/solo";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PlinkoGame } from "@/components/casino/solo/plinko-game";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Play Plinko with lucky coins earned on Titan's TF2 servers: pick a risk, drop a ball through twelve rows of pegs and get what its slot pays. Every round is provably fair.",
	path: "/arcade/plinko",
	title: "Plinko",
});

export default async function PlinkoPage() {
	const initial = await apiGetOrNull<PlinkoView>("/api/casino/plinko");
	// The game reads its table from the URL.
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Plinko", path: "/arcade/plinko" },
				])}
			/>
			<Suspense>
				<PlinkoGame initial={initial} />
			</Suspense>
		</>
	);
}
