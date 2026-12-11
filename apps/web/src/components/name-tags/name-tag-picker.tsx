"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { CircleAlertIcon, CircleSlashIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

import { ChoiceTile } from "@/components/flair/look-tiles";
import { PRESETS } from "@/components/inventory/constants";

import { TagPicture } from "./name-card";
import {
	equipTag,
	isBackMade,
	isTagItem,
	otherSlot,
	sameTag,
	sameValue,
	tagFromItem,
	tagsOfSlots,
} from "./name-fit";
import { NamePreview } from "./name-preview";
import type {
	ChatPrefix,
	NameDyes,
	NameSelf,
	NameSlot,
	NameSlots,
	SlotValue,
	TagItem,
} from "./types";
import { slotLabel } from "./types";

const WORN_NOTE: Record<NameSlot, string> = {
	back: "Worn after",
	front: "Worn before",
};
const WHERE: Record<NameSlot, string> = {
	back: "after your name",
	front: "before your name",
};

const toTag = (row: InventoryRow): TagItem => ({
	function: row.function,
	image: row.image,
	inventoryId: row.id,
	itemId: row.itemId,
	name: row.name,
	quality: row.quality,
});

/** Tags made for this side first (a starred tag was made for after the name). */
function sortFor(slot: NameSlot, rows: InventoryRow[]): InventoryRow[] {
	const fits = (row: InventoryRow) =>
		isBackMade(row.name) === (slot === "back");
	return [...rows.filter(fits), ...rows.filter((row) => !fits(row))];
}

export interface PickerProps {
	dyes?: NameDyes;
	hasBackSlot?: boolean;
	/** Shown in place of the tags when they could not be loaded. */
	loadError?: ReactNode;
	onClose: () => void;
	onSave: (next: NameSlots) => void;
	/** The player's name tags; undefined while they load. */
	owned: InventoryRow[] | undefined;
	prefix?: ChatPrefix | null;
	preset: number;
	/** Why the last save failed, or null. */
	saveError: string | null;
	saving: boolean;
	self: NameSelf;
	/** What is saved now. */
	slots: NameSlots;
}

function PickerBody({
	slot,
	dyes,
	hasBackSlot = true,
	loadError,
	onClose,
	onSave,
	owned,
	prefix,
	saveError,
	saving,
	self,
	slots,
}: PickerProps & { slot: NameSlot }) {
	const [choice, setChoice] = useState<SlotValue>(slots[slot]);
	const [trying, setTrying] = useState<SlotValue>();
	const other = otherSlot(slot);
	const next = equipTag(slots, slot, choice);
	const shown = equipTag(slots, slot, trying === undefined ? choice : trying);
	const dirty = !sameValue(choice, slots[slot]);
	const option = (value: SlotValue) => ({
		disabled: saving,
		onClick: () => setChoice(value),
		onTry: (on: boolean) => setTrying(on ? value : undefined),
		selected: sameValue(choice, value),
	});
	const moving = next.moved && isTagItem(choice);
	return (
		<>
			<NamePreview
				compact
				dyes={dyes}
				prefix={prefix}
				self={self}
				tags={tagsOfSlots(shown.slots, hasBackSlot)}
			/>
			<div className="flex max-h-[30vh] flex-wrap gap-2 overflow-y-auto p-1 sm:max-h-[36vh]">
				<ChoiceTile name="Empty slot" {...option(null)}>
					<CircleSlashIcon className="size-6 text-muted-foreground" />
				</ChoiceTile>
				<ChoiceTile name="Random" note="A favourite tag" {...option("random")}>
					<TagPicture value="random" />
				</ChoiceTile>
				{owned
					? sortFor(slot, owned).map((row) => {
							const tag = toTag(row);
							let note: string | undefined;
							if (sameTag(slots[other], tag)) {
								note = WORN_NOTE[other];
							} else if (isBackMade(row.name)) {
								note = "Made for after";
							}
							return (
								<ChoiceTile
									key={row.id}
									name={tagFromItem(row).text}
									note={note}
									quality={row.quality}
									{...option(tag)}
								>
									<TagPicture value={tag} />
								</ChoiceTile>
							);
						})
					: null}
				{owned || loadError
					? null
					: Array.from({ length: 6 }, (_, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
							<Skeleton className="size-20" key={i} />
						))}
			</div>
			{loadError}
			{owned?.length === 0 ? (
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint px-3 py-2.5">
					<p className="text-sm">
						You do not own a name tag yet.
						<span className="block text-muted-foreground text-xs">
							Buy one in the Shop, or from another player on the Market.
						</span>
					</p>
					<div className="flex gap-2">
						<Button
							nativeButton={false}
							render={<Link href={"/shop?category=Name%20Tag" as Route} />}
							size="sm"
							variant="outline"
						>
							Name tags in the Shop
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/market" />}
							size="sm"
							variant="outline"
						>
							Market
						</Button>
					</div>
				</div>
			) : (
				<p className="text-muted-foreground text-xs">
					{moving && isTagItem(choice)
						? `"${tagFromItem(choice).text}" moves here from the slot ${WHERE[other]}. That slot will be empty: one tag cannot be worn twice.`
						: "Pick a tag to see it on your name. Nothing changes until you save."}
				</p>
			)}
			{saveError ? (
				<Alert variant="destructive">
					<CircleAlertIcon />
					<AlertDescription>
						Your name tags were not saved, nothing has changed. {saveError}
					</AlertDescription>
				</Alert>
			) : null}
			<DialogFooter>
				<Button disabled={saving} onClick={onClose} variant="outline">
					Cancel
				</Button>
				<Button disabled={!dirty || saving} onClick={() => onSave(next.slots)}>
					{saving ? "Saving" : "Save"}
				</Button>
			</DialogFooter>
		</>
	);
}

/**
 * "Select item to equip" for one of the two name tag slots: the live name
 * preview on top, the player's tags under it. Pointing at a tag tries it on,
 * picking selects it, Save writes it. Draws only what it is given.
 */
export function NameTagPicker({
	slot,
	...props
}: PickerProps & { slot: NameSlot | null }) {
	return (
		<Dialog
			onOpenChange={(open) => (open ? null : props.onClose())}
			open={slot !== null}
		>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Select item to equip</DialogTitle>
					<DialogDescription>
						{slot
							? `${slotLabel(slot, props.hasBackSlot)} · Preset ${PRESETS[props.preset]}`
							: null}
					</DialogDescription>
				</DialogHeader>
				{slot ? <PickerBody key={slot} slot={slot} {...props} /> : null}
			</DialogContent>
		</Dialog>
	);
}
