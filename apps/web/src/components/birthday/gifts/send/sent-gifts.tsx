"use client";

import type { BirthdayGiftList } from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";

import { QueryState, SkeletonList } from "@/components/site/query-state";

import { PresentCard } from "../present-card";
import { giftsOf, useSentGifts } from "../use-birthday-gifts";

/** "Gifts you sent": wrapped, opened (when) or returned, newest first. */
export function SentGifts({ initial }: { initial?: BirthdayGiftList }) {
	const list = useSentGifts(initial);
	const gifts = giftsOf(list.data);
	return (
		<section aria-labelledby="sent-gifts-title" className="space-y-3">
			<h2 className="font-semibold text-lg" id="sent-gifts-title">
				Gifts you sent
			</h2>
			<QueryState
				empty={
					<Empty className="border border-dashed">
						<EmptyHeader>
							<EmptyTitle>No gifts sent yet</EmptyTitle>
							<EmptyDescription>
								Gifts you wrap for friends show up here, with when they were
								opened.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={list.data ? null : list.error}
				errorTitle="Couldn't load the gifts you sent"
				isEmpty={gifts.length === 0}
				loading={list.isPending}
				onRetry={() => list.refetch()}
				skeleton={
					<div className="grid gap-2 sm:grid-cols-2">
						<SkeletonList className="h-24 rounded-2xl" count={2} />
					</div>
				}
			>
				<ul className="grid gap-2 sm:grid-cols-2">
					{gifts.map((gift) => (
						<li key={gift.id}>
							<PresentCard gift={gift} side="sent" />
						</li>
					))}
				</ul>
				{list.hasNextPage ? (
					<Button
						disabled={list.isFetchingNextPage}
						onClick={() => list.fetchNextPage()}
						size="sm"
						variant="outline"
					>
						{list.isFetchingNextPage ? "Loading…" : "Load more"}
					</Button>
				) : null}
			</QueryState>
		</section>
	);
}
