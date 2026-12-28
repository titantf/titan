"use client";

import type {
	BirthdayGift,
	BirthdayGiftList,
} from "@hype/contracts/birthday-gifts";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useEffect, useState } from "react";

import { InfiniteEnd } from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";

import { PresentCard } from "./present-card";
import { PresentUnwrap } from "./present-unwrap";
import { mustReadOn, PRESENTS_TITLE, shownPresents } from "./presents-shown";
import { giftsOf, useOpenGift, useReceivedGifts } from "./use-birthday-gifts";

/**
 * The profile owner's presents from friends (`GET /received`), for the
 * birthday banner's `presents` slot or, on other days, a section of its own
 * while presents are still wrapped (they never expire). Unwrap opens the
 * present in a dialog; `presentId` (`?present=` from a notification) opens
 * that one at once. Reads older pages until it finds one of them, and renders
 * nothing while there is nothing to show.
 * The profile loads this module on demand through received-presents-slot.tsx
 * (webperf first-load budget): import the slot there, not this file.
 */
export function ReceivedPresents({
	initial,
	presentId,
	standalone = false,
}: {
	/** First page from the server render, so the section does not pop in. */
	initial?: BirthdayGiftList;
	presentId?: string;
	/** Outside the birthday banner: only wrapped presents, with a heading. */
	standalone?: boolean;
}) {
	const list = useReceivedGifts(initial);
	const [openId, setOpenId] = useState<string | null>(presentId ?? null);
	// The gift as it was when the dialog opened: the unwrap keeps its own copy.
	const [shown, setShown] = useState<BirthdayGift | null>(null);
	const gifts = giftsOf(list.data);
	const listed = shownPresents(gifts, standalone);
	const target =
		shown ?? (openId ? (gifts.find((g) => g.id === openId) ?? null) : null);
	// One page at a time; a page that failed waits for the next refresh.
	const { fetchNextPage } = list;
	const readOn =
		!(list.isFetching || list.isError) &&
		mustReadOn(gifts, list.hasNextPage, standalone, openId ?? undefined);
	useEffect(() => {
		if (readOn) {
			fetchNextPage();
		}
	}, [fetchNextPage, readOn]);

	const close = () => {
		setOpenId(null);
		setShown(null);
		// A notification's `?present=` has done its job: Back or Forward to
		// this page must not open the present again.
		const url = new URL(window.location.href);
		if (url.searchParams.has("present")) {
			url.searchParams.delete("present");
			window.history.replaceState(null, "", `${url.pathname}${url.search}`);
		}
	};

	if (list.error && !list.data) {
		return standalone ? null : (
			<QueryError
				error={list.error}
				onRetry={() => list.refetch()}
				title="Couldn't load your presents"
			/>
		);
	}
	if (listed.length === 0 && !target) {
		return null;
	}

	return (
		<section
			aria-label={standalone ? undefined : "Presents from friends"}
			aria-labelledby={standalone ? "birthday-presents-title" : undefined}
			className={standalone ? "space-y-3 rounded-xl bg-tint p-4" : "space-y-2"}
		>
			{standalone ? (
				<h2 className="font-semibold" id="birthday-presents-title">
					{PRESENTS_TITLE}
				</h2>
			) : null}
			<ul className="grid gap-2 sm:grid-cols-2">
				{listed.map((gift) => (
					<li key={gift.id}>
						<PresentCard
							gift={gift}
							onUnwrap={() => {
								setOpenId(gift.id);
								setShown(gift);
							}}
							side="received"
						/>
					</li>
				))}
			</ul>
			<InfiniteEnd inPanel noun="presents" query={list} />
			<PresentDialog gift={target} onClose={close} pressed={shown !== null} />
		</section>
	);
}

/** The unwrap, in a dialog, while `gift` is set. */
function PresentDialog({
	gift,
	onClose,
	pressed,
}: {
	gift: BirthdayGift | null;
	onClose: () => void;
	/** Opened with the card's Unwrap, so it needs no second press. */
	pressed: boolean;
}) {
	const open = useOpenGift();
	// The title names the sender; the unwrap below does not repeat it.
	const title = `A present from ${gift?.from.name || "a friend"}`;
	return (
		<Dialog
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={gift !== null}
		>
			<DialogContent className="gap-4 sm:max-w-md">
				<DialogTitle className="text-center">{title}</DialogTitle>
				<DialogDescription className="sr-only">
					Unwrap the present to see what is inside.
				</DialogDescription>
				{gift ? (
					<PresentUnwrap
						gift={gift}
						key={gift.id}
						onClose={onClose}
						onOpen={async () => (await open.mutateAsync(gift.id)).gift}
						pressed={pressed}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
