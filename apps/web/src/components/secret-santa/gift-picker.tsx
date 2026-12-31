"use client";

// Step 1 of the gift: pick 1 to 5 copies with the site's shared item picker
// (#937). Every copy of the inventory is listed; one that cannot go into a
// gift shows greyed out with the reason. A computer shows the picker in the
// page, a phone opens it as a bottom drawer from the tray.

import {
	SANTA_GIFT_MAX_ITEMS,
	type SantaGiftableItem,
	type SantaGiftableList,
} from "@hype/contracts/secret-santa";
import { Button } from "@hype/ui/components/button";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { Credits } from "@/components/core/num";
import {
	ItemPicker,
	ItemPickerDialog,
} from "@/components/items/picker/item-picker";
import { lostPicks } from "@/components/items/picker/lost-picks";
import { LostPicksNote } from "@/components/items/picker/lost-picks-note";
import { api } from "@/lib/api-client";

import { GiftItem } from "./gift-item";
import { SANTA_KEY } from "./use-santa";

function Tray({
	picked,
	onRemove,
	onAdd,
}: {
	picked: SantaGiftableItem[];
	onRemove: (item: SantaGiftableItem) => void;
	/** Phones: an empty slot opens the picker. */
	onAdd?: () => void;
}) {
	const empty = SANTA_GIFT_MAX_ITEMS - picked.length;
	return (
		<ul className="grid grid-cols-5 gap-1.5 sm:gap-2">
			{picked.map((item) => (
				<li
					className="relative min-w-0 rounded-xl bg-brand/15 p-1"
					key={item.id}
				>
					<GiftItem artOnly item={item} />
					<button
						aria-label={`Take ${item.name} out of the gift`}
						className="absolute top-0.5 right-0.5 flex size-6 items-center justify-center rounded-full bg-background/90 text-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						onClick={() => onRemove(item)}
						type="button"
					>
						<XIcon aria-hidden="true" className="size-3.5" />
					</button>
				</li>
			))}
			{Array.from({ length: empty }, (_, n) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: empty slots
				<li className="min-w-0" key={`slot-${n}`}>
					{onAdd ? (
						<button
							aria-label="Add an item"
							className="flex aspect-square w-full items-center justify-center rounded-xl bg-tint text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							onClick={onAdd}
							type="button"
						>
							<PlusIcon aria-hidden="true" className="size-5" />
						</button>
					) : (
						<span className="block aspect-square w-full rounded-xl bg-tint" />
					)}
				</li>
			))}
		</ul>
	);
}

function NothingToGive({ minimum }: { minimum: number }) {
	return (
		<div className="rounded-2xl bg-tint p-5">
			<p className="font-semibold">Your inventory is empty</p>
			<p className="mt-1 text-muted-foreground text-sm">
				A gift item must be worth more than <Credits cents={minimum} /> at the
				shop price. Get one from the shop or the market.
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<Button
					nativeButton={false}
					render={<Link href="/shop" />}
					variant="outline"
				>
					Open shop
				</Button>
				<Button
					nativeButton={false}
					render={<Link href="/market" />}
					variant="outline"
				>
					Open market
				</Button>
			</div>
		</div>
	);
}

export function GiftPicker({
	inParcel,
	picked,
	onChange,
	minimum,
}: {
	/** Items already in the wrapped parcel (not in the inventory now). */
	inParcel: SantaGiftableItem[];
	picked: SantaGiftableItem[];
	onChange: (items: SantaGiftableItem[]) => void;
	/** What each item must be worth more than, in cents. */
	minimum: number;
}) {
	const mobile = useIsMobile();
	const box = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const [hint, setHint] = useState("");
	const list = useQuery({
		queryFn: () => api.get<SantaGiftableList>("/api/secret-santa/giftable"),
		queryKey: [...SANTA_KEY, "giftable"],
	});
	const items = useMemo(
		() => (list.data ? [...inParcel, ...list.data.items] : undefined),
		[inParcel, list.data]
	);
	const ids = useMemo(() => picked.map((p) => p.id), [picked]);
	// The picks are kept while the player is elsewhere on the site (#6164).
	const lost = useMemo(() => lostPicks(picked, items), [picked, items]);
	const full = picked.length >= SANTA_GIFT_MAX_ITEMS;
	const toggle = (item: SantaGiftableItem) => {
		setHint("");
		if (ids.includes(item.id)) {
			onChange(picked.filter((p) => p.id !== item.id));
		} else if (full) {
			setHint(`A gift holds at most ${SANTA_GIFT_MAX_ITEMS} items.`);
		} else {
			onChange([...picked, item]);
		}
	};
	const remove = (item: SantaGiftableItem) =>
		onChange(picked.filter((p) => p.id !== item.id));
	const takeOut = (gone: string[]) => {
		setHint("");
		onChange(picked.filter((p) => !gone.includes(p.id)));
		box.current?.focus();
	};
	const common = {
		empty: <NothingToGive minimum={minimum} />,
		error: list.error,
		items,
		loading: list.isPending,
		// A present somebody else wrapped has no item id, and no value to show.
		meta: (item: SantaGiftableItem) =>
			item.itemId ? <Credits cents={item.valueCents} /> : null,
		onRetry: () => list.refetch(),
		onToggle: toggle,
		picked: ids,
	};
	const count = `${picked.length} of ${SANTA_GIFT_MAX_ITEMS} picked`;
	return (
		<div
			className="rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
			ref={box}
			tabIndex={-1}
		>
			<div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
				<h3 className="font-semibold">1. Pick the items</h3>
				<p className="text-muted-foreground text-sm tabular-nums">{count}</p>
			</div>
			<p className="mb-3 text-muted-foreground text-sm">
				Each item must be worth more than <Credits cents={minimum} />. Gift Shop
				items count too. Favourited items, items on hold and refund tickets
				cannot be given; they show greyed out with the reason.
			</p>
			<Tray
				onAdd={mobile ? () => setOpen(true) : undefined}
				onRemove={remove}
				picked={picked}
			/>
			{lost.length > 0 ? (
				<div className="mt-3">
					<LostPicksNote lost={lost} onTakeOut={takeOut} />
				</div>
			) : null}
			{mobile ? (
				<>
					<Button
						className="mt-3 w-full"
						onClick={() => setOpen(true)}
						variant="secondary"
					>
						{picked.length > 0 ? "Change items" : "Choose items"}
					</Button>
					<ItemPickerDialog
						{...common}
						description={
							<>
								Each item must be worth more than <Credits cents={minimum} />.
							</>
						}
						footer={hint || count}
						onOpenChange={setOpen}
						open={open}
						title="Pick the gift items"
					/>
				</>
			) : (
				<ItemPicker
					{...common}
					className="mt-4 h-[36rem] rounded-2xl bg-tint/50 p-3"
				/>
			)}
			<p
				aria-live="polite"
				className="mt-2 min-h-5 text-sm text-warning"
				role="status"
			>
				{hint}
			</p>
		</div>
	);
}
