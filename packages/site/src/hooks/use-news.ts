"use client";

import {
	NEWS_PATH,
	type News,
	type NewsSection,
	type SectionNews,
} from "@hype/contracts/whats-new";
import {
	type QueryClient,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

/**
 * What is new since the player last looked, in every section at once (#1559):
 * the one request behind every counter. Signed out there is nothing to count.
 */
export function useNews(): News | undefined {
	const { data: me } = useMe();
	const signedIn = Boolean(me);
	const { data } = useQuery({
		enabled: signedIn,
		queryFn: () => api.get<News>(NEWS_PATH),
		queryKey: NEWS_KEY,
		// Live hint `news` clears a counter that was seen on another device.
		refetchInterval: livePoll(60_000),
		staleTime: 60_000,
	});
	return signedIn ? data : undefined;
}

/** The section once seen: only what waits to be claimed stays. */
const asSeen = (one: SectionNews): SectionNews => ({
	...one,
	count: 0,
	ids: [],
});

async function sendSeen(client: QueryClient, section: NewsSection, at: string) {
	// An answer from before the visit must not bring the number back.
	await client.cancelQueries({ queryKey: NEWS_KEY });
	client.setQueryData<News>(
		NEWS_KEY,
		(news) =>
			news && {
				...news,
				sections: news.sections.flatMap((one) => {
					if (one.id !== section) {
						return [one];
					}
					return one.claim ? [asSeen(one)] : [];
				}),
			}
	);
	try {
		client.setQueryData(
			NEWS_KEY,
			await api.put<News>(`${NEWS_PATH}/seen`, { at, section })
		);
	} catch {
		// Not saved: the next poll shows the number again, and this sends again.
	}
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The page of a section is open: what is new there counts as seen once the
 * page is on screen, on every device. Answers the ids that were new when it
 * opened (and any that arrive while it stays open), so the list can mark them
 * and put them first; a later visit starts with none. `null`: a view of the
 * page that shows no section.
 */
export function useSectionVisit(
	section: NewsSection | null
): ReadonlySet<string> {
	const client = useQueryClient();
	const found = useNews()?.sections.find((one) => one.id === section);
	const [visit, setVisit] = useState<{
		ids: ReadonlySet<string>;
		section: NewsSection | null;
	}>({ ids: NONE, section });
	const kept = visit.section === section ? visit.ids : NONE;
	const arrived = found?.ids.filter((id) => !kept.has(id)) ?? [];
	const ids = arrived.length > 0 ? new Set([...kept, ...arrived]) : kept;
	if (ids !== visit.ids) {
		setVisit({ ids, section });
	}

	const at = found && found.count > 0 ? found.at : null;
	useEffect(() => {
		if (!(at && section)) {
			return;
		}
		const see = () => {
			if (document.visibilityState === "visible") {
				document.removeEventListener("visibilitychange", see);
				sendSeen(client, section, at).catch(() => undefined);
			}
		};
		document.addEventListener("visibilitychange", see);
		see();
		return () => document.removeEventListener("visibilitychange", see);
	}, [at, client, section]);
	return ids;
}

/** `items` with the new ones first, each part in the order it had. */
export function newFirst<T>(
	items: readonly T[],
	isNew: (item: T) => boolean
): T[] {
	return [...items.filter(isNew), ...items.filter((item) => !isNew(item))];
}
