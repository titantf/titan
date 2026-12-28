import type { SeasonsResponse } from "@hype/contracts/progression";
import { redirect } from "next/navigation";

import { SeasonsAddress } from "@/components/seasons/seasons-address";
import { CAREER_HREF } from "@/config/leaderboard-pages";
import { apiGetPublic } from "@/lib/api";

import SeasonsPage, { metadata as seasons } from "./seasons/page";

/** Names Seasons' own address to search engines (canonical). */
export const metadata = seasons;

/**
 * `current` is also the last season, frozen, until the next one opens. Without
 * an answer it opens Career, never an error page.
 */
const seasonRuns = () =>
	apiGetPublic<SeasonsResponse>("/api/progression/seasons").then(
		({ current }) => current?.status === "active",
		() => false
	);

/**
 * /leaderboards: the running season, or Career when none runs (#2051). The
 * season is drawn right here: sending the visitor on to its address first cost
 * a slow phone most of a second before anything showed (#1459). The address
 * follows once the page is up. An old link with a region or country is on
 * Career before it gets here (lib/addresses/profile.ts).
 */
export default async function LeaderboardsIndexPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	if (!(await seasonRuns())) {
		redirect(CAREER_HREF);
	}
	return (
		<>
			<SeasonsAddress />
			<SeasonsPage searchParams={searchParams} />
		</>
	);
}
