"use client";

// The items that go into a birthday gift, picked with the site's shared item
// picker (#937). Every copy of the inventory is listed; one that cannot go
// into a gift shows greyed out with the server's reason. A computer shows
// the picker in the page, a phone opens it as a bottom drawer.

import {
	BIRTHDAY_GIFT_MAX_ITEMS,
	type BirthdayGiftableItem,
} from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { XIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useMemo, useRef, useState } from "react";

import {
	ItemPicker,
	ItemPickerDialog,
} from "@/components/items/picker/item-picker";
import { lostPicks } from "@/components/items/picker/lost-picks";
import { LostPicksNote } from "@/components/items/picker/lost-picks-note";
import { idTime } from "@/lib/object-id";

import { GiftItemTile } from "../gift-contents";
import { useGiftableItems } from "../use-birthday-gifts";

/** The picked copies, each with a button to take it out again. */
function Picked({
	picked,
	onRemove,
}: {
	picked: BirthdayGiftableItem[];
	onRemove: (item: BirthdayGiftableItem) => void;
}) {
	if (picked.length === 0) {
		return null;
	}
	return (
		<ul aria-label="Picked items" className="flex flex-wrap gap-2">
			{picked.map((item) => (
				<li className="relative" key={item.id} title={item.name}>
					<GiftItemTile item={item} size={56} />
					<button
						aria-label={`Take ${item.name} out of the gift`}
						className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-background text-foreground shadow-sm hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						onClick={() => onRemove(item)}
						type="button"
					>
						<XIcon aria-hidden="true" className="size-3.5" />
					</button>
				</li>
			))}
		</ul>
	);
}

function NothingToGive() {
	return (
		<div className="rounded-2xl bg-tint p-5">
			<p className="font-semibold">Your inventory is empty</p>
			<p className="mt-1 text-muted-foreground text-sm">
				A birthday gift holds items. Get some from the shop or the market first.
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

/**
 * Pick 1 to BIRTHDAY_GIFT_MAX_ITEMS copies from the viewer's inventory.
 * Copies that cannot be given (favourited, equipped, Flair, gift cards and
 * the like) are listed but greyed out, with the server's reason.
 */
export function GiftItems({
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
	const mobile = useIsMobile();
	const box = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const [hint, setHint] = useState("");
	const list = useGiftableItems();
	const items = useMemo(
		() => list.data?.map((item) => ({ ...item, addedAt: idTime(item.id) })),
		[list.data]
	);
	const ids = useMemo(() => picked.map((p) => p.id), [picked]);
	// The picks are kept while the player is elsewhere on the site (#6164).
	const lost = useMemo(() => lostPicks(picked, items), [picked, items]);
	const toggle = (item: BirthdayGiftableItem) => {
		setHint("");
		if (ids.includes(item.id)) {
			onChange(picked.filter((p) => p.id !== item.id));
		} else if (picked.length >= BIRTHDAY_GIFT_MAX_ITEMS) {
			setHint(`A gift holds at most ${BIRTHDAY_GIFT_MAX_ITEMS} items.`);
		} else {
			onChange([...picked, item]);
		}
	};
	const remove = (item: BirthdayGiftableItem) => {
		setHint("");
		onChange(picked.filter((p) => p.id !== item.id));
	};
	const takeOut = (gone: string[]) => {
		setHint("");
		onChange(picked.filter((p) => !gone.includes(p.id)));
		box.current?.focus();
	};
	const common = {
		empty: <NothingToGive />,
		error: list.error,
		items,
		loading: list.isPending,
		onRetry: () => list.refetch(),
		onToggle: toggle,
		picked: ids,
	};
	const count = `${picked.length} of ${BIRTHDAY_GIFT_MAX_ITEMS} picked`;
	return (
		<div
			className="space-y-3 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
			id="gift-items"
			ref={box}
			// Focus target of the form's error summary (useFormErrors).
			tabIndex={-1}
			{...invalid}
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4">
				<p className="text-muted-foreground text-sm">
					Favourited and equipped items, Flair, gift cards, Titan+ passes, EXP
					packs and refund tickets cannot be given. They show greyed out with
					the reason.
				</p>
				<p className="text-muted-foreground text-sm tabular-nums">{count}</p>
			</div>
			<Picked onRemove={remove} picked={picked} />
			<LostPicksNote lost={lost} onTakeOut={takeOut} />
			{mobile ? (
				<>
					<Button
						className="w-full"
						onClick={() => setOpen(true)}
						type="button"
						variant="secondary"
					>
						{picked.length > 0 ? "Change items" : "Choose items"}
					</Button>
					<ItemPickerDialog
						{...common}
						description={`Pick up to ${BIRTHDAY_GIFT_MAX_ITEMS} items.`}
						footer={hint || count}
						onOpenChange={setOpen}
						open={open}
						title="Pick the gift items"
					/>
				</>
			) : (
				<ItemPicker
					{...common}
					className="h-[36rem] rounded-2xl bg-tint/50 p-3"
				/>
			)}
			<p
				aria-live="polite"
				className="min-h-5 text-sm text-warning"
				role="status"
			>
				{hint}
			</p>
			{error}
		</div>
	);
}
