"use client";

import { PlusIcon, ShuffleIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SlotTile } from "@/components/flair/look-tiles";
import { PRESETS } from "@/components/inventory/constants";
import { ItemImg } from "@/components/items/item-image";
import { nameColorStyle } from "@/lib/name-color";

import { isTagItem, tagFromItem, tagsOfSlots } from "./name-fit";
import { NamePreview } from "./name-preview";
import {
	type ChatPrefix,
	type NameDyes,
	type NameSelf,
	type NameSlot,
	type NameSlots,
	type SlotValue,
	slotLabel,
	slotShortLabel,
} from "./types";

/** The picture of what a slot holds: the tag in its own colour, or a mark. */
export function TagPicture({ value }: { value: SlotValue }) {
	if (value === null) {
		return <PlusIcon className="size-5 text-muted-foreground" />;
	}
	if (value === "random") {
		return <ShuffleIcon className="size-6 text-muted-foreground" />;
	}
	return (
		<ItemImg
			alt={value.name}
			color={value.function}
			image={value.image}
			preview={{
				function: value.function,
				image: value.image,
				itemId: value.itemId,
				name: value.name,
				quality: value.quality,
			}}
			quality={value.quality}
		/>
	);
}

function describe(label: string, value: SlotValue): string {
	if (value === null) {
		return `${label} (empty)`;
	}
	if (value === "random") {
		return `${label}: Random Item`;
	}
	return `${label}: ${value.quality} ${tagFromItem(value).text}`;
}

/**
 * The loadout's "Name" group: the two tag slots laid out as the name line
 * itself (tag, name, tag), the group's other slots (`children`: the dyes),
 * and the live preview of the result. Draws only what it is given.
 */
export function NameCard({
	activePreset,
	children,
	dyes,
	hasBackSlot = true,
	onPick,
	prefix,
	preset,
	self,
	slots,
}: {
	activePreset: number;
	/** The other slots of the group (Name Dye, Chat Dye). */
	children?: ReactNode;
	dyes?: NameDyes;
	/** False while the server offers only today's one slot. */
	hasBackSlot?: boolean;
	onPick: (slot: NameSlot) => void;
	prefix?: ChatPrefix | null;
	preset: number;
	self: NameSelf;
	slots: NameSlots;
}) {
	const tile = (slot: NameSlot) => {
		const value = slots[slot];
		return (
			<SlotTile
				ariaLabel={describe(slotLabel(slot, hasBackSlot), value)}
				label={slotShortLabel(slot, hasBackSlot)}
				onClick={() => onPick(slot)}
				quality={isTagItem(value) ? value.quality : undefined}
				tip={
					value === "random"
						? "A favourite name tag, picked each time you connect."
						: undefined
				}
			>
				<TagPicture value={value} />
			</SlotTile>
		);
	};
	return (
		<section
			aria-label="Your name and its tags"
			className="min-w-0 scroll-mt-24 space-y-3 rounded-lg bg-tint p-3 md:col-span-2"
			id="name"
		>
			<div className="flex items-center justify-between gap-2">
				<h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
					Name
				</h3>
				<span className="rounded-full bg-tint px-2 py-0.5 font-medium text-[10px] text-muted-foreground">
					In game and on the site, preset {PRESETS[preset]}
				</span>
			</div>
			<div className="flex flex-wrap items-start gap-x-6 gap-y-3">
				<div className="flex min-w-0 items-start gap-3">
					{tile("front")}
					<p className="flex h-20 min-w-0 items-center font-semibold text-xl tracking-tight">
						<span className="truncate" style={nameColorStyle(self.nameColor)}>
							{self.name}
						</span>
					</p>
					{hasBackSlot ? tile("back") : null}
				</div>
				{children ? (
					// The page's own tiles: the same label line height as the tag tiles.
					<div className="flex flex-wrap gap-2 leading-tight">{children}</div>
				) : null}
				<p className="max-w-sm text-muted-foreground text-xs lg:ml-auto lg:text-right">
					{hasBackSlot
						? "One tag before your name, one after it. The same tag cannot be in both."
						: "A name tag goes before your name. A starred tag goes after it."}
				</p>
			</div>
			<NamePreview
				dyes={dyes}
				prefix={prefix}
				self={self}
				tags={tagsOfSlots(slots, hasBackSlot)}
			/>
			{preset === activePreset ? null : (
				<p className="text-muted-foreground text-xs">
					You are editing preset {PRESETS[preset]}. Other players see your
					current preset, {PRESETS[activePreset]}.
				</p>
			)}
		</section>
	);
}
