"use client";

// What frees a worn, favourite, listed or traded item, right where the
// player reads why it cannot go in. The page does the work (`onFree`).
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";

import { ConfirmButton } from "@/components/core/confirm-button";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { FREE_TEXT, LOCK_TEXT } from "./labels";
import { type FreeableLock, freeableLock, lockOf } from "./rules";
import type { OwnedItem } from "./types";

/** Takes one lock off an item. */
export type OnFree = (item: OwnedItem, lock: FreeableLock) => void;

/**
 * "Unequip", "Remove heart", "Remove listing" or "Cancel trade", whichever
 * the item needs next. Nothing for an item that can never go in.
 */
export function FreeButton({
	className,
	item,
	onFree,
}: {
	className?: string;
	item: OwnedItem;
	onFree: OnFree;
}) {
	const lock = freeableLock(item);
	if (!lock) {
		return null;
	}
	const { ask, label } = FREE_TEXT[lock];
	const name = `${item.quality} ${plainText(item.name)}`;
	if (ask) {
		return (
			<ConfirmButton
				className={className}
				confirmLabel={label}
				description={ask.description}
				label={`${label}: ${name}`}
				onConfirm={() => onFree(item, lock)}
				size="xs"
				title={ask.title(name)}
			>
				{label}
			</ConfirmButton>
		);
	}
	return (
		<Button
			aria-label={`${label}: ${name}`}
			className={className}
			onClick={() => onFree(item, lock)}
			size="xs"
			variant="outline"
		>
			{label}
		</Button>
	);
}

function LockedRow({ item, onFree }: { item: OwnedItem; onFree: OnFree }) {
	const lock = lockOf(item);
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<span className="min-w-0">
				<span className="text-foreground">
					{item.quality} <ColouredText text={item.name} />
				</span>
				{lock ? `: ${LOCK_TEXT[lock].why}` : null}
			</span>
			<FreeButton item={item} onFree={onFree} />
		</li>
	);
}

/** Locked items by name, each with why and what frees it. */
export function LockedRows({
	items,
	onFree,
}: {
	items: readonly OwnedItem[];
	onFree: OnFree;
}) {
	return (
		<ul className="mt-2 space-y-1.5">
			{items.map((item) => (
				<LockedRow item={item} key={item.id} onFree={onFree} />
			))}
		</ul>
	);
}
