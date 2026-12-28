import type { Metadata } from "next";

import { CouplesBoard } from "@/components/stats/couples-board";
import { COUPLES_HREF } from "@/config/leaderboard-pages";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"The players married the longest on Titan and the couples with the most time together.",
	path: COUPLES_HREF,
	title: "Couple leaderboards",
});

export default async function CouplesLeaderboardPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	return <CouplesBoard params={await searchParams} />;
}
