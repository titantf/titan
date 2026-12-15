"use client";

import { PlusIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { ItemImg } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { qualityColor } from "@/lib/items";

import { slotLabel } from "./labels";
import type { Slot } from "./rules";
import type { OwnedItem } from "./types";

/** A dimension line over a row of slots, with what the row takes. */
export function Dimension({ label }: { label: string }) {
	return (
		<div className="bp-dim">
			<span className="bp-dim-line" data-start="">
				<svg aria-hidden="true" viewBox="0 0 6 8">
					<path d="M0 4 6 0v8z" />
				</svg>
			</span>
			<span className="bp-label min-w-0 text-center">{label}</span>
			<span className="bp-dim-line">
				<svg aria-hidden="true" viewBox="0 0 6 8">
					<path d="M6 4 0 0v8z" />
				</svg>
			</span>
		</div>
	);
}

/** The arrow from the inputs to the output (down on a phone). */
export function SheetArrow() {
	return (
		<div className="bp-arrow" data-turn="">
			<svg aria-hidden="true" viewBox="0 0 10 8">
				<path d="M10 4 0 0v8z" />
			</svg>
		</div>
	);
}

/** The picture in a slot: the item, the item it waits for, or a plus. */
function SlotArt({ slot, picked }: { slot: Slot; picked?: OwnedItem }) {
	const shown = picked ?? slot.input.item;
	if (!shown) {
		return <PlusIcon aria-hidden="true" className="size-4 opacity-70" />;
	}
	return (
		<ItemImg
			alt=""
			className={picked ? undefined : "bp-slot-ghost"}
			image={shown.image}
			preview={fromBasic(shown)}
			quality={shown.quality}
			size={72}
		/>
	);
}

/**
 * One input slot of the sheet. Empty, it is a dashed outline in the colour
 * of the quality it takes (an exact item shows faint); filled, it holds the
 * item. Clicking an empty slot makes it the one the picker fills; clicking a
 * filled slot takes the item out again.
 */
export function SlotButton({
	slot,
	picked,
	issue,
	active = false,
	destroyed = false,
	readOnly = false,
	delayMs = 0,
	onClick,
}: {
	slot: Slot;
	picked?: OwnedItem;
	/** Why the picked item cannot be used any more ("Sold"). */
	issue?: string;
	active?: boolean;
	/** The craft went through: the item is gone. */
	destroyed?: boolean;
	readOnly?: boolean;
	delayMs?: number;
	onClick?: () => void;
}) {
	const quality =
		picked?.quality ?? slot.input.item?.quality ?? slot.input.match.quality;
	const flag = (on: unknown) => (on ? "" : undefined);
	const state = {
		"aria-label": slotLabel(slot, picked, issue, destroyed),
		className: "bp-slot",
		"data-active": flag(active && !destroyed),
		"data-destroyed": flag(picked && destroyed),
		"data-filled": flag(picked),
		"data-issue": flag(issue && !destroyed),
		style: {
			"--bp-delay": `${delayMs}ms`,
			...(quality ? { "--q": qualityColor(quality) } : {}),
		} as CSSProperties,
	};
	const body = (
		<>
			<span aria-hidden="true" className="bp-slot-no">
				{slot.number}
			</span>
			<SlotArt picked={picked} slot={slot} />
			{state["data-issue"] === "" ? (
				<span className="absolute inset-x-0 -bottom-2 mx-auto w-fit max-w-full truncate rounded bg-destructive px-1 font-medium text-[10px] text-background leading-4">
					{issue}
				</span>
			) : null}
		</>
	);
	if (readOnly || destroyed) {
		return (
			<span role="img" {...state}>
				{body}
			</span>
		);
	}
	return (
		<button
			aria-pressed={picked ? undefined : active}
			onClick={onClick}
			title={picked ? `${picked.quality} ${picked.name}` : undefined}
			type="button"
			{...state}
		>
			{body}
		</button>
	);
}
