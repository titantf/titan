"use client";

// The home feed's filter (#1707): which kinds of post, whose, and from which
// rarity on. A link's filter comes before the player's own; the own one is
// kept on the account, signed out in this browser.
import {
	cleanFeedChoice,
	FEED_CHOICE_PARAMS,
	type FeedChoice,
	feedChoiceKey,
	feedChoiceOfKey,
	feedChoiceQuery,
	NO_FILTER,
} from "@hype/contracts/feed-kinds";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useSearchParams } from "next/navigation";
import { useStoredValue } from "@/hooks/use-stored-value";
import { api } from "@/lib/api-client";
import { platform } from "@/lib/platform";
import { linkedChoice, narrowedChoice } from "./feed-choice";
import { tabHref } from "./feed-tabs";
import { errorToast } from "./feedback";
import type { useFeedTab } from "./use-feed-tab";

const PATH = "/api/social/feed/filter";
const SAVED_KEY = ["social", "feed-filter"] as const;
/** Signed out: the choice as `feedChoiceKey` writes it. */
const STORED = "titan:feed-filter";
const KEEP_MS = 5 * 60_000;

/** The player's own choice; `undefined` while it is being read. */
function useSavedChoice(
	on: boolean,
	signedIn: boolean,
	initial: FeedChoice | undefined
) {
	const queryClient = useQueryClient();
	const [stored, setStored] = useStoredValue(STORED);
	const saved = useQuery({
		enabled: on && signedIn,
		// Kept for the visit: without it Back would start from `initial`, the
		// choice from before the player changed it here.
		gcTime: Number.POSITIVE_INFINITY,
		initialData: initial,
		queryFn: () => api.get<FeedChoice>(PATH),
		queryKey: SAVED_KEY,
		// A change made on another device does not move the feed while it is read.
		refetchOnWindowFocus: false,
		staleTime: KEEP_MS,
	});
	const put = useMutation({
		mutationFn: (choice: FeedChoice) => api.put<FeedChoice>(PATH, choice),
		onError: (error) => {
			errorToast(error, "Could not save your filter. Try again.");
			queryClient.invalidateQueries({ queryKey: SAVED_KEY });
		},
		// One after the other, so the last switch is the one that stays.
		scope: { id: "feed-filter" },
	});

	const save = (choice: FeedChoice) => {
		if (!signedIn) {
			setStored(feedChoiceKey(choice) || null);
			return;
		}
		queryClient.cancelQueries({ queryKey: SAVED_KEY });
		queryClient.setQueryData<FeedChoice>(SAVED_KEY, choice);
		put.mutate(choice);
	};

	if (!signedIn) {
		return { choice: feedChoiceOfKey(stored ?? ""), save };
	}
	const data = saved.data as FeedChoice | undefined;
	if (data) {
		return { choice: cleanFeedChoice(data), save };
	}
	return { choice: saved.isError ? NO_FILTER : undefined, save };
}

/** Without a filter in it, and otherwise the same. */
function withoutFilter(search: string): string {
	const params = new URLSearchParams(search);
	for (const name of FEED_CHOICE_PARAMS) {
		params.delete(name);
	}
	const rest = params.toString();
	return rest ? `?${rest}` : "";
}

/** Whose posts needs an account. */
const allowed = (choice: FeedChoice, signedIn: boolean): FeedChoice =>
	signedIn ? choice : { ...choice, from: "everyone" };

export function useFeedFilter(
	home: ReturnType<typeof useFeedTab>,
	{
		initial,
		on,
	}: {
		/** The saved choice, when the server page read it. */
		initial?: FeedChoice;
		/** Off in a feed without the bar: nothing is asked or filtered. */
		on: boolean;
	}
) {
	const { signedIn, tab } = home;
	const pathname = usePathname();
	const saved = useSavedChoice(on, signedIn, initial);
	const linked = linkedChoice(useSearchParams());
	const link = linked && allowed(linked, signedIn);
	// Following, Players and News have a page each: Recent, filtered.
	const narrowed = narrowedChoice(tab);
	const choice =
		narrowed ?? link ?? allowed(saved.choice ?? NO_FILTER, signedIn);
	const asked = on && !narrowed ? choice : NO_FILTER;

	/**
	 * Filters by `next` from now on and answers how to undo that. A choice
	 * that came with a link or a page becomes the player's own only here.
	 */
	const change = (next: FeedChoice): (() => void) => {
		const before = saved.choice ?? NO_FILTER;
		saved.save(next);
		if (!(narrowed || linked)) {
			return () => saved.save(before);
		}
		const { search } = window.location;
		const page = narrowed ? tabHref("recent", signedIn) : pathname;
		platform().pushUrl(`${page}${withoutFilter(search)}`);
		const here = window.location.pathname;
		return () => {
			saved.save(before);
			// Still on the feed: back to the link as it was.
			if (window.location.pathname === here) {
				platform().pushUrl(`${pathname}${search}`);
			}
		};
	};

	return {
		change,
		choice,
		/** What the feed's requests carry. */
		query: feedChoiceQuery(asked),
		/** The same as one text, for the cache; "" when nothing is filtered. */
		queryKey: feedChoiceKey(asked),
		/** False until the choice is known. */
		ready: Boolean(narrowed || link || !on || saved.choice),
		reset: () => {
			change(NO_FILTER);
		},
		/** This feed with this filter, for anyone: signed out, `/` is no feed. */
		shareHref: narrowed
			? `/feed/${tab}`
			: `${tab === "foryou" ? "/activity" : `/feed/${tab}`}?${feedChoiceKey(choice)}`,
	};
}

export type FeedFilterState = ReturnType<typeof useFeedFilter>;
