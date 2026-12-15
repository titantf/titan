"use client";

import {
	BIRTHDAY_GIFT_MAX_ITEMS,
	type BirthdayGiftableItem,
} from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";

import { QueryState, SkeletonList } from "@/components/site/query-state";

import { GiftItemTile } from "../gift-contents";
import { useGiftableItems } from "../use-birthday-gifts";

/** One copy: a toggle, or a disabled tile that says why it cannot go. */
function Choice({
	item,
	picked,
	onToggle,
}: {
	item: BirthdayGiftableItem;
	picked: boolean;
	onToggle: () => void;
}) {
	const reasonId = useId();
	const blocked = item.blocked !== null;
	return (
		<button
			aria-describedby={blocked ? reasonId : undefined}
			aria-disabled={blocked || undefined}
			aria-pressed={blocked ? undefined : picked}
			className={cn(
				"relative flex w-full flex-col items-center gap-1.5 rounded-2xl p-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
				blocked && "cursor-not-allowed opacity-55",
				!blocked && (picked ? "bg-brand/20" : "hover:bg-tint")
			)}
			onClick={blocked ? undefined : onToggle}
			type="button"
		>
			<GiftItemTile item={item} size={88} />
			<span className="line-clamp-2 w-full font-medium text-xs leading-tight">
				{item.name}
			</span>
			{blocked ? (
				<span
					className="w-full text-[11px] text-muted-foreground leading-tight"
					id={reasonId}
				>
					{item.blocked}
				</span>
			) : null}
			{picked ? (
				<span className="absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground">
					<CheckIcon aria-hidden="true" className="size-3.5" />
				</span>
			) : null}
		</button>
	);
}

/**
 * Pick 1 to BIRTHDAY_GIFT_MAX_ITEMS copies from the viewer's inventory, a
 * page at a time. Copies that cannot be given (favourited, equipped, busy,
 * not tradable) are listed but disabled, with the server's reason.
 */
export function ItemPicker({
	picked,
	onChange,
	error,
	invalid,
}: {
	picked: BirthdayGiftableItem[];
	onChange: (items: BirthdayGiftableItem[]) => void;
	/** The field's inline error (useFormErrors). */
	error?: ReactNode;
	invalid?: { "aria-describedby"?: string; "aria-invalid"?: true };
}) {
	const [page, setPage] = useState(1);
	const [hint, setHint] = useState("");
	const list = useGiftableItems(page);
	const items = list.data?.items ?? [];
	const isPicked = (item: BirthdayGiftableItem) =>
		picked.some((p) => p.id === item.id);
	const toggle = (item: BirthdayGiftableItem) => {
		setHint("");
		if (isPicked(item)) {
			onChange(picked.filter((p) => p.id !== item.id));
		} else if (picked.length >= BIRTHDAY_GIFT_MAX_ITEMS) {
			setHint(`A gift holds at most ${BIRTHDAY_GIFT_MAX_ITEMS} items.`);
		} else {
			onChange([...picked, item]);
		}
	};
	return (
		<div
			className="space-y-3 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
			id="gift-items"
			// Focus target of the form's error summary (useFormErrors).
			tabIndex={-1}
			{...invalid}
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4">
				<p className="text-muted-foreground text-sm">
					Favourited and equipped items, Flair, gift cards, Titan+ passes, EXP
					packs and refund tickets cannot be given.
				</p>
				<p className="text-muted-foreground text-sm tabular-nums">
					{picked.length} of {BIRTHDAY_GIFT_MAX_ITEMS} picked
				</p>
			</div>
			<QueryState
				empty={
					<div className="rounded-2xl bg-tint p-5">
						<p className="font-semibold">Your inventory is empty</p>
						<p className="mt-1 text-muted-foreground text-sm">
							A birthday gift holds items. Get some from the shop or the market
							first.
						</p>
						<Button
							className="mt-3"
							nativeButton={false}
							render={<Link href="/shop" />}
							variant="outline"
						>
							Open shop
						</Button>
					</div>
				}
				error={list.data ? null : list.error}
				errorTitle="Couldn't load your inventory"
				isEmpty={items.length === 0}
				loading={list.isPending}
				onRetry={() => list.refetch()}
				skeleton={
					<div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
						<SkeletonList className="aspect-square rounded-xl" count={6} />
					</div>
				}
			>
				<ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
					{items.map((item) => (
						<li key={item.id}>
							<Choice
								item={item}
								onToggle={() => toggle(item)}
								picked={isPicked(item)}
							/>
						</li>
					))}
				</ul>
			</QueryState>
			{list.data && list.data.pages > 1 ? (
				<div className="flex items-center justify-between gap-3 text-sm">
					<Button
						disabled={page <= 1 || list.isFetching}
						onClick={() => setPage(page - 1)}
						variant="outline"
					>
						Previous
					</Button>
					<span className="text-muted-foreground tabular-nums">
						Page {page} of {list.data.pages}
					</span>
					<Button
						disabled={page >= list.data.pages || list.isFetching}
						onClick={() => setPage(page + 1)}
						variant="outline"
					>
						Next
					</Button>
				</div>
			) : null}
			<p className="min-h-5 text-sm text-warning" role="status">
				{hint}
			</p>
			{error}
		</div>
	);
}
