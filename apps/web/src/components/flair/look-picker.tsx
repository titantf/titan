"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { FlairKind, FlairLoadout } from "@hype/contracts/flair-catalog";
import type { WardrobeItem } from "@hype/contracts/wardrobe-catalog";
import { formatPlay, HOURS, WARDROBE } from "@hype/contracts/wardrobe-catalog";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { CircleSlashIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

import { tryOn } from "./flair-model";
import type { FlairSelf, SeasonProgressMap } from "./flair-preview";
import {
	FlairPicture,
	FlairPreview,
	listedFlairOfKind,
	lockedLabel,
	lockedReason,
} from "./flair-preview";
import type { LookSlot } from "./look-slots";
import { slotLabel } from "./look-slots";
import { ChoiceTile } from "./look-tiles";

function WardrobePicture({ item }: { item: WardrobeItem }) {
	return (
		// biome-ignore lint/performance/noImgElement: tiny static stills from public/
		<img
			alt=""
			className="size-full rounded-md object-cover"
			height={68}
			src={item.image}
			width={68}
		/>
	);
}

/**
 * The tiles of one flair kind in the picker: the empty slot, then the items
 * the listing rule lists (listedFlairOfKind), owned first, each in catalogue
 * order. A locked tile says how to get it. `onTry` gets the id pointed at
 * (null for the empty slot), undefined when the pointer leaves.
 */
export function FlairChoices({
	kind,
	owned,
	equipped,
	pending,
	progress,
	owner,
	onPick,
	onLocked,
	onTry,
}: {
	kind: FlairKind;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending: boolean;
	progress: SeasonProgressMap;
	/** SteamID64 the pictures are drawn for. */
	owner: string;
	onPick: (itemId: string | null) => void;
	onLocked: (reason: string) => void;
	onTry: (itemId: string | null | undefined) => void;
}) {
	const items = listedFlairOfKind(kind, owned, progress);
	const sorted = [
		...items.filter((i) => owned.has(i.id)),
		...items.filter((i) => !owned.has(i.id)),
	];
	return (
		<div className="flex max-h-[44vh] flex-wrap gap-2 overflow-y-auto pt-1">
			<ChoiceTile
				disabled={pending}
				name="Empty slot"
				onClick={() => onPick(null)}
				onTry={(on) => onTry(on ? null : undefined)}
				selected={equipped[kind] === undefined}
			>
				<CircleSlashIcon className="text-muted-foreground size-6" />
			</ChoiceTile>
			{sorted.map((item) => {
				const mine = owned.has(item.id);
				const itemProgress = progress.get(item.id);
				return (
					<ChoiceTile
						disabled={pending}
						key={item.id}
						locked={!mine}
						lockText={mine ? undefined : lockedLabel(item, itemProgress)}
						name={plainText(item.name)}
						onClick={() =>
							mine
								? onPick(item.id)
								: onLocked(lockedReason(item, itemProgress))
						}
						onTry={(on) => onTry(on ? item.id : undefined)}
						quality={item.quality}
						selected={equipped[kind] === item.id}
					>
						<FlairPicture item={item} kind={kind} owner={owner} />
					</ChoiceTile>
				);
			})}
		</div>
	);
}

/**
 * The "Select item to wear" dialog of one slot. A chunk of its own:
 * profile-look.tsx loads it when a slot is first pressed.
 */
export function LookPicker({
	slot,
	self,
	owned,
	equipped,
	pending,
	progress,
	onClose,
	onEquip,
	onLocked,
}: {
	slot: LookSlot | null;
	self: FlairSelf;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending: boolean;
	progress: SeasonProgressMap;
	onClose: () => void;
	onEquip: (kind: FlairKind, itemId: string | null) => void;
	onLocked: (reason: string) => void;
}) {
	const [trying, setTrying] = useState<{
		kind: FlairKind;
		id: string | null;
	}>();
	const close = () => {
		setTrying(undefined);
		onClose();
	};
	let body: ReactNode = null;
	if (slot?.source === "flair") {
		const { kind } = slot;
		body = (
			<>
				<FlairPreview loadout={tryOn(equipped, trying)} self={self} />
				<FlairChoices
					equipped={equipped}
					kind={kind}
					onLocked={onLocked}
					onPick={(id) => {
						onEquip(kind, id);
						close();
					}}
					onTry={(id) => setTrying(id === undefined ? undefined : { id, kind })}
					owned={owned}
					owner={self.steamId}
					pending={pending}
					progress={progress}
				/>
				<p className="text-muted-foreground text-xs">
					Point at an item to try it on. Locked items say how to get them.
				</p>
			</>
		);
	} else if (slot?.source === "wardrobe") {
		const items = WARDROBE.filter((i) => i.kind === slot.kind);
		body = (
			<>
				<div className="flex max-h-[50vh] flex-wrap gap-2 overflow-y-auto">
					<ChoiceTile name="Empty slot" onClick={close} selected>
						<CircleSlashIcon className="text-muted-foreground size-6" />
					</ChoiceTile>
					{items.map((item) => (
						<ChoiceTile
							key={item.id}
							locked
							lockText={formatPlay(HOURS[item.kind])}
							name={plainText(item.name)}
							onClick={() =>
								onLocked(
									`${plainText(item.name)} is sold in the Shop's cosmetics. Once bought it lands in your backpack and you wear it here.`
								)
							}
						>
							<WardrobePicture item={item} />
						</ChoiceTile>
					))}
				</div>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p className="text-muted-foreground text-xs">
						Bought cosmetics land in your backpack and are worn from here.
					</p>
					<Button
						nativeButton={false}
						render={<Link href="/wardrobe" />}
						size="sm"
						variant="outline"
					>
						Browse cosmetics in the Shop
					</Button>
				</div>
			</>
		);
	}
	return (
		<Dialog
			onOpenChange={(open) => (open ? null : close())}
			open={Boolean(slot)}
		>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Select item to wear</DialogTitle>
					<DialogDescription>
						{slot ? `${slotLabel(slot)} · Profile look` : null}
					</DialogDescription>
				</DialogHeader>
				{body}
			</DialogContent>
		</Dialog>
	);
}
