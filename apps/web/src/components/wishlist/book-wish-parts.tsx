"use client";

// What the wishlist draws in a collection book (#4987): the heart and the line
// of a tile, the filter, and the button of a section.
import type { WishSectionResult } from "@hype/contracts/wishlist";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { HeartIcon } from "lucide-react";

import { toastError } from "@/components/commerce/use-api-error";
import type { CollectionItem } from "@/components/inventory/types";
import { FilterChip } from "@/components/site/filter-chip";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import {
	addedLine,
	fitLine,
	isMissing,
	notWished,
	tileLine,
} from "./book-wishes";
import { useBookWishes } from "./book-wishes-provider";
import { useViewWishlist } from "./use-view-wishlist";
import { useRefreshWishlist } from "./use-wishlist";
import { WishButton } from "./wish-button";

/** The heart of a missing item in your own book. */
export function TileHeart({ item }: { item: CollectionItem }) {
	const wishes = useBookWishes();
	return wishes?.kind === "own" && isMissing(item) ? (
		<WishButton
			className="absolute top-0.5 right-0.5 size-7 rounded-full bg-background/85 hover:bg-background"
			itemId={item.itemId}
		/>
	) : null;
}

/** "Missing", "On your wishlist", "You have 2", "In the shop". */
export function TileLine({ item }: { item: CollectionItem }) {
	const line = tileLine(item, useBookWishes());
	return line ? (
		<p
			className={cn(
				"mt-1 text-center text-xs tabular-nums leading-tight",
				line.good ? "font-semibold text-success" : "text-muted-foreground"
			)}
		>
			{line.text}
		</p>
	) : null;
}

/** Shows only what is on your wishlist; nothing while no item of it is. */
export function WishFilterChip({
	count,
	onChange,
	pressed,
}: {
	count: number;
	onChange: (pressed: boolean) => void;
	pressed: boolean;
}) {
	return count > 0 ? (
		<FilterChip
			className="ml-auto"
			count={count}
			onClick={() => onChange(!pressed)}
			pressed={pressed}
			size="sm"
		>
			<HeartIcon
				aria-hidden="true"
				className="size-3.5 fill-current text-rose-500"
			/>
			On my wishlist
		</FilterChip>
	) : null;
}

/** "Add 12 missing to wishlist", in your own book. */
export function AddMissing({
	items,
	section,
}: {
	/** All items of the section, whatever a filter shows of it. */
	items: readonly CollectionItem[];
	/** Its key. */
	section: string;
}) {
	const wishes = useBookWishes();
	const refresh = useRefreshWishlist();
	const viewList = useViewWishlist();
	const add = useMutation({
		meta: { refreshed: true },
		mutationFn: () =>
			api.put<WishSectionResult>(
				`/api/commerce/wishlist/sections/${encodeURIComponent(section)}`
			),
		onError: toastError,
		onSettled: refresh,
		onSuccess: ({ added }) =>
			toast.success(addedLine(added), { action: viewList }),
	});
	if (wishes?.kind !== "own") {
		return null;
	}
	const missing = notWished(items, wishes.ids);
	if (missing === 0) {
		return null;
	}
	const line = fitLine(missing, wishes.left);
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1 max-md:w-full">
			{wishes.left > 0 ? (
				<Button
					busy={add.isPending}
					className="max-md:h-11 max-md:w-full"
					onClick={() => add.mutate()}
					size="sm"
					variant="secondary"
				>
					<HeartIcon />
					Add {missing} missing to wishlist
				</Button>
			) : null}
			{line ? <p className="text-muted-foreground text-xs">{line}</p> : null}
		</div>
	);
}
