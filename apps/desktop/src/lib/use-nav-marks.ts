// What is new on titan.tf for the signed-in account (#1559): the website's one
// request behind every counter, read for the sidebar's rows. Opening a page
// marks it seen there (the page is the website's own), and a live hint clears
// the number here.
import { NEWS_PATH, type News } from "@hype/contracts/whats-new";
import { type Mark, marksByHref } from "@hype/site/lib/nav-marks";
import { useQuery } from "@tanstack/react-query";

import { launcherFetch } from "../site/platform";
import { pollEvery, useActivity } from "./activity";
import { keys } from "./keys";
import { useLivePoll } from "./live";
import { markOf } from "./nav-mark";
import { useAccount } from "./queries";
import type { NavItem } from "./sidebar-items";

const QUIET_POLL_MS = 5 * 60_000;

/** Null when titan.tf has no answer: no counters, and no error to show. */
async function readNews(): Promise<News | null> {
	const answer = await launcherFetch(NEWS_PATH);
	return answer.ok ? ((await answer.json()) as News) : null;
}

export function useNavMarks(): (item: NavItem) => Mark {
	const account = useAccount().data?.user.id;
	const refetchInterval = pollEvery(
		useActivity(),
		useLivePoll(60_000),
		QUIET_POLL_MS
	);
	const { data } = useQuery({
		enabled: account !== undefined,
		queryFn: readNews,
		queryKey: [...keys.news, account],
		refetchInterval,
		retry: false,
	});
	const marks = marksByHref(account ? (data ?? undefined) : undefined, 0);
	return (item) => markOf(item, marks);
}
