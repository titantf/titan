"use client";

import type {
	CollectionDetail,
	CollectionItem,
	CollectionItemsResult,
} from "@hype/contracts/workshop-social";
import { Badge } from "@hype/ui/components/badge";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	type QueryKey,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon, LibraryIcon, XIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { announce, moveFocus } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { readAfterLastChange } from "./collection-reread";
import { ON_MEDIA_BADGE } from "./shared";
import { socialErrorToast } from "./social-feedback";
import { SubmissionCard, SubmissionGrid } from "./submission-card";

const nameOf = (item: CollectionItem) =>
	item.submission?.title ?? "the deleted submission";

/**
 * The owner's tools under a card: its position, move earlier, move later,
 * remove. Real buttons, so the order can be changed by keyboard alone; the
 * new position is announced to screen readers.
 */
function OwnerTools({
	item,
	index,
	total,
	onMove,
	onRemove,
}: {
	item: CollectionItem;
	index: number;
	total: number;
	onMove: (index: number, delta: -1 | 1) => void;
	onRemove: (item: CollectionItem) => void;
}) {
	const name = nameOf(item);
	return (
		<div className="flex items-center justify-between gap-1 rounded-lg bg-tint p-1">
			<span className="px-1.5 font-semibold text-muted-foreground text-xs tabular-nums">
				<span className="sr-only">Position </span>
				{index + 1}
				<span className="sr-only"> of {total}</span>
			</span>
			<div className="flex items-center">
				<Button
					aria-label={`Move ${name} earlier`}
					data-reorder={`${item.submissionId}:up`}
					disabled={index === 0}
					onClick={() => onMove(index, -1)}
					size="icon-sm"
					variant="ghost"
				>
					<ArrowUpIcon />
				</Button>
				<Button
					aria-label={`Move ${name} later`}
					data-reorder={`${item.submissionId}:down`}
					disabled={index === total - 1}
					onClick={() => onMove(index, 1)}
					size="icon-sm"
					variant="ghost"
				>
					<ArrowDownIcon />
				</Button>
				<Button
					aria-label={`Remove ${name} from the collection`}
					onClick={() => onRemove(item)}
					size="icon-sm"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
		</div>
	);
}

/** A row the owner still holds for a submission that was deleted. */
function GoneCard({ children }: { children: ReactNode }) {
	return (
		<article className="flex flex-col overflow-hidden rounded-xl bg-card">
			<div className="relative aspect-square bg-muted">
				<LibraryIcon className="absolute inset-0 m-auto size-8 text-muted-foreground" />
			</div>
			<div className="flex-1 space-y-1 p-3">
				<h2 className="font-medium text-sm">Deleted submission</h2>
				<p className="text-muted-foreground text-xs">
					It was removed from the workshop. Visitors do not see this slot.
				</p>
			</div>
			<div className="px-2 pb-2">{children}</div>
		</article>
	);
}

/**
 * The items of a collection as workshop cards, in the collection's order.
 * For the owner each card gets the tools to move and remove it; every
 * change is saved at once (requests queue, so the last order always wins).
 */
export function CollectionItems({
	detail,
	queryKey,
}: {
	detail: CollectionDetail;
	/** The detail query: changes are shown from its cache at once. */
	queryKey: QueryKey;
}) {
	const { id } = detail.collection;
	const owner = detail.permissions.canEdit;
	const queryClient = useQueryClient();
	const show = (items: CollectionItem[]) =>
		queryClient.setQueryData<CollectionDetail>(queryKey, (old) =>
			old
				? {
						...old,
						collection: { ...old.collection, itemCount: items.length },
						items,
					}
				: old
		);
	const failed = (error: unknown) => {
		socialErrorToast(error);
		queryClient.invalidateQueries({ queryKey });
	};
	// One queue for this collection: a move sent before a remove lands first.
	const scope = { id: `workshop-collection-${id}` };
	const mutationKey = ["workshop", "collection-items", id];
	const readAgain = () =>
		readAfterLastChange(queryClient, { mutationKey, queryKey });
	const reorder = useMutation({
		mutationFn: (order: string[]) =>
			api.put<CollectionItemsResult>(`/api/workshop/collections/${id}/order`, {
				order,
			}),
		mutationKey,
		onError: failed,
		onSuccess: readAgain,
		scope,
	});
	const remove = useMutation({
		mutationFn: (submissionId: string) =>
			api.delete<CollectionItemsResult>(
				`/api/workshop/collections/${id}/items/${submissionId}`
			),
		mutationKey,
		onError: failed,
		onSuccess: () => {
			toast.success("Removed from the collection.");
			readAgain();
		},
		scope,
	});

	const move = (index: number, delta: -1 | 1) => {
		const to = index + delta;
		const item = detail.items[index];
		if (!item || to < 0 || to >= detail.items.length) {
			return;
		}
		const next = detail.items.filter((_, n) => n !== index);
		next.splice(to, 0, item);
		show(next);
		reorder.mutate(next.map((entry) => entry.submissionId));
		announce(`${nameOf(item)} is now ${to + 1} of ${next.length}.`);
		moveFocus(
			`[data-reorder="${item.submissionId}:${delta < 0 ? "up" : "down"}"]`
		);
	};
	const drop = (item: CollectionItem) => {
		const index = detail.items.indexOf(item);
		const next = detail.items.filter((entry) => entry !== item);
		show(next);
		remove.mutate(item.submissionId);
		// Focus goes to the card that took its place (or the one before).
		const neighbour = next[Math.min(index, next.length - 1)];
		moveFocus(
			neighbour ? `[data-reorder="${neighbour.submissionId}:up"]` : undefined
		);
	};

	if (detail.items.length === 0) {
		return (
			<div className="space-y-3 rounded-xl bg-tint px-4 py-8 text-center">
				<LibraryIcon className="mx-auto size-8 text-muted-foreground" />
				<p className="font-medium">
					{owner ? "This collection is empty" : "Nothing in here yet"}
				</p>
				<p className="mx-auto max-w-prose text-muted-foreground text-sm">
					{owner
						? "Open a submission in the workshop and choose Add to collection. It lands at the end of this list."
						: "The owner has not added any submissions yet."}
				</p>
				{owner ? (
					<Link className={cn(buttonVariants({ size: "sm" }))} href="/workshop">
						Browse the workshop
					</Link>
				) : null}
			</div>
		);
	}
	return (
		<SubmissionGrid>
			{detail.items.map((item, index) => {
				const tools = owner ? (
					<OwnerTools
						index={index}
						item={item}
						onMove={move}
						onRemove={drop}
						total={detail.items.length}
					/>
				) : null;
				if (!item.submission) {
					return <GoneCard key={item.submissionId}>{tools}</GoneCard>;
				}
				return (
					<SubmissionCard
						item={item.submission}
						key={item.submissionId}
						note={
							item.hidden ? (
								<Badge className={ON_MEDIA_BADGE} variant="secondary">
									Hidden from visitors
								</Badge>
							) : null
						}
						priority={index < 4}
					>
						{tools}
					</SubmissionCard>
				);
			})}
		</SubmissionGrid>
	);
}
