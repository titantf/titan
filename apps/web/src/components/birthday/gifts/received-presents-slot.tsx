"use client";

// The profile's place for the owner's presents from friends. The presents
// list, its cards, the unwrap dialog with the item reveal, the wrap art and
// both gift stylesheets are one chunk of their own (next/dynamic), out of the
// profile's first load (webperf, scripts/webperf/bundle-budget.ts). It loads
// only when the server's first page has a present to show or older pages may
// have one (the list reads on by itself), or when one arrives while the
// profile is open (the live topic `birthday-gifts` refreshes the watch query
// below). With no present this slot renders nothing, on the server and in the
// browser.

import type {
	BirthdayGift,
	BirthdayGiftList,
} from "@hype/contracts/birthday-gifts";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { Suspense } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { api } from "@/lib/api-client";
import { BIRTHDAY_PRESENTS_WATCH_KEY } from "@/lib/live/query-keys";

import {
	hasPresentsToShow,
	mustReadOn,
	PRESENTS_TITLE,
	shownPresents,
} from "./presents-shown";
import { BIRTHDAY_GIFTS_API } from "./use-birthday-friends";

const ReceivedPresents = dynamic(() =>
	import("./received-presents").then((m) => m.ReceivedPresents)
);

/**
 * Heights of a present card (present-card.tsx) as measured in the browser at
 * 1440 and 390 px: wrapped (art, sender, arrival, Unwrap) and opened with one
 * item and a one-line note. Larger gifts grow past it; the wrapped ones, the
 * cards a notification leads to, match.
 */
const WRAPPED_CARD = "h-[6.875rem]";
const OPENED_CARD = "h-[10.125rem]";

interface SlotProps {
	/** First page from the server render (`GET /received`). */
	initial?: BirthdayGiftList;
	presentId?: string;
	/** Outside the birthday banner: only wrapped presents, with a heading. */
	standalone?: boolean;
}

/** This first page has a present to show, or an older page may have it. */
const needsList = (
	page: BirthdayGiftList | undefined,
	standalone: boolean,
	presentId?: string
): boolean => {
	const gifts = page?.items ?? [];
	return (
		hasPresentsToShow(gifts, standalone, presentId) ||
		mustReadOn(gifts, Boolean(page?.nextCursor), standalone, presentId)
	);
};

/** Owner only: the presents from friends, loaded once there is one to show. */
export function ReceivedPresentsSlot({
	initial,
	presentId,
	standalone = false,
}: SlotProps) {
	const initialShows = needsList(initial, standalone, presentId);
	// Only while nothing shows: a live hint refetches it, and a present in the
	// answer loads the list. The list keeps its own query from then on.
	const watch = useQuery({
		enabled: !initialShows,
		initialData: initial,
		queryFn: () => api.get<BirthdayGiftList>(`${BIRTHDAY_GIFTS_API}/received`),
		queryKey: BIRTHDAY_PRESENTS_WATCH_KEY,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const page = initialShows ? initial : watch.data;
	const gifts = page?.items ?? [];
	// Once loaded the list stays: it hides itself when every present is gone.
	const loaded = useOpenedOnce(needsList(page, standalone, presentId));
	if (!loaded) {
		return null;
	}
	return (
		<Suspense
			fallback={<PresentsPlaceholder gifts={gifts} standalone={standalone} />}
		>
			<ReceivedPresents
				initial={page}
				presentId={presentId}
				standalone={standalone}
			/>
		</Suspense>
	);
}

/**
 * The list's frame while its chunk downloads (a client navigation, such as
 * a notification's link): the same section, heading and grid, one card-sized
 * block per present, so nothing below moves when the cards arrive.
 */
function PresentsPlaceholder({
	gifts,
	standalone,
}: {
	gifts: readonly BirthdayGift[];
	standalone: boolean;
}) {
	const cards = shownPresents(gifts, standalone);
	if (cards.length === 0) {
		return null;
	}
	const list = (
		<ul aria-hidden="true" className="grid gap-2 sm:grid-cols-2">
			{cards.map((gift) => (
				<li key={gift.id}>
					<Skeleton
						className={cn(
							"rounded-2xl",
							gift.state === "wrapped" ? WRAPPED_CARD : OPENED_CARD
						)}
					/>
				</li>
			))}
		</ul>
	);
	return standalone ? (
		<section
			aria-busy="true"
			aria-label={PRESENTS_TITLE}
			className="space-y-3 rounded-xl bg-tint p-4"
		>
			<h2 className="font-semibold">{PRESENTS_TITLE}</h2>
			{list}
		</section>
	) : (
		<div aria-busy="true" className="space-y-2">
			{list}
		</div>
	);
}
