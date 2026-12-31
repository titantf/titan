"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	type FlairKind,
	type FlairLoadout,
	findFlairItem,
	shownFlair,
	themeHides,
} from "@hype/contracts/flair-catalog";
import { isOwnPieceId } from "@hype/contracts/flair-piece-id";
import { siteItemOfLegacyId } from "@hype/contracts/site-items";
import { OWN_SITE_THEME_ITEM } from "@hype/contracts/site-themes";
import { OWN_THEME_ID, type OwnTheme } from "@hype/contracts/theme-look";
import {
	type WardrobeKind,
	type WardrobeLoadout,
	wardrobeKindOf,
} from "@hype/contracts/wardrobe-catalog";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { CircleSlashIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useRef, useState } from "react";

import { useItemView } from "@/components/commerce/use-item-view";
import { withCurrency } from "@/components/core/currency-amount";
import { tryOn } from "@/components/flair/flair-model";
import { SiteThemePreview } from "@/components/site-themes/site-theme-preview";
import { DesignLink } from "./design-link";
import { designIn, opensInDesigner } from "./design-slot";
import { DesignTiles } from "./design-tiles";
import {
	FlairPicture,
	FlairPreview,
	type FlairSelf,
	listedFlairOfKind,
	lockedLabel,
} from "./flair-preview";
import { flairLockedNote, type LockedNote } from "./locked-note";
import {
	inLookSlot,
	type LookListKind,
	type LookSlot,
	slotLabel,
	wornLook,
} from "./look-slots";
import { ChoiceTile } from "./look-tiles";
import { withOwnTheme } from "./use-my-flair";
import { WardrobeChoices } from "./wardrobe-choices";

/** The Wardrobe picker's note before a tile is pressed. */
const WARDROBE_HINT: LockedNote = {
	text: "Press one to see it on a 3D figure. They are sold for credits, which you earn by playing.",
};

/** What an item of a slot does once worn, for a player who owns one. */
const wardrobeHint = (kind: LookListKind): LockedNote => ({
	text:
		kind === "unusual"
			? "It burns over your figure on your profile and the podiums."
			: "You wear one pose at a time: a new one replaces the last.",
});

/** The note, until the player owns the item it sells. */
function openNote(
	note: LockedNote | null,
	owned: ReadonlySet<string>
): LockedNote | null {
	if (!note?.itemId) {
		return note;
	}
	// One of TF2's own looks goes by its own id.
	const sold = siteItemOfLegacyId(Number(note.itemId))?.id ?? note.itemId;
	return owned.has(sold) ? null : note;
}

/** The note under the tiles, pinned to the bottom of the phone drawer. */
function NoteBar({
	note,
	hint = "",
	mouseHint,
	onBuy,
}: {
	note: LockedNote | null;
	hint?: string;
	/** Goes before the hint where the preview shows: not on a phone. */
	mouseHint?: string;
	/** Opens the shop item of a note that sells one. */
	onBuy: (itemId: string) => void;
}) {
	const itemId = note?.itemId;
	return (
		<div
			className="flex flex-wrap items-center justify-between gap-2 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-4 max-md:bg-popover max-md:px-4 max-md:pt-2 max-md:pb-4"
			data-drawer-footer=""
			role="status"
		>
			<p
				className={
					note ? "min-w-0 flex-1 text-sm" : "text-muted-foreground text-xs"
				}
			>
				{note === null && mouseHint ? (
					<span className="max-md:hidden">{mouseHint} </span>
				) : null}
				{withCurrency(note === null ? hint : note.text)}
			</p>
			{note?.href ? (
				<Button
					nativeButton={false}
					render={<Link href={note.href as Route} />}
					size="sm"
				>
					{note.label}
				</Button>
			) : null}
			{note && itemId ? (
				<Button onClick={() => onBuy(itemId)} size="sm">
					{note.label}
				</Button>
			) : null}
		</div>
	);
}

/**
 * The preview card is taller in a theme than without one. The window keeps the
 * taller height, so its tiles and buttons stay under the pointer while themes
 * are tried on. The preview answers a mouse over a tile; a phone has none, and
 * its half-screen drawer has no room for it, so there the tiles get the room.
 */
const PREVIEW_PLACE = "contents max-md:hidden";
const THEME_PLACE = "max-md:hidden md:grid md:min-h-[310px] md:content-center";

/** What is in a theme slot while a design of the player's own is worn. */
const OWN_ID = { siteTheme: OWN_SITE_THEME_ITEM, theme: OWN_THEME_ID } as const;

/** What is pointed at: an item, the empty slot (null), or an own design. */
interface Trying {
	design?: OwnTheme;
	id: string | null;
	kind: FlairKind;
}

/** What a slot shows above its tiles: a page of the site, or the profile. */
function SlotPreview({
	kind,
	equipped,
	trying,
	note,
	self,
}: {
	kind: FlairKind;
	equipped: FlairLoadout;
	trying: Trying | undefined;
	note: LockedNote | null;
	self: FlairSelf;
}) {
	const shown =
		kind === "theme" && trying?.design
			? withOwnTheme(equipped, trying.design)
			: tryOn(equipped, trying);
	if (kind !== "siteTheme") {
		return (
			<div className={kind === "theme" ? THEME_PLACE : PREVIEW_PLACE}>
				<FlairPreview loadout={shown} self={self} />
			</div>
		);
	}
	// On a phone nothing is pointed at: the locked theme pressed last is it.
	const asked =
		!trying && note?.itemId
			? siteItemOfLegacyId(Number(note.itemId))?.id
			: undefined;
	const design = (trying ? trying.design : equipped.siteOwn)?.look;
	return (
		<SiteThemePreview
			design={asked ? undefined : design}
			itemId={asked ?? shown.siteTheme}
		/>
	);
}

/** The line under the title: the slot, and where it shows. */
function slotLine(slot: LookSlot): string {
	const place: Partial<Record<LookSlot["kind"], string>> = {
		pose: "Shown on your avatar, your profile and podiums",
		siteTheme: "Website",
	};
	return `${slotLabel(slot)} · ${place[slot.kind] ?? "Profile look"}`;
}

/** The line under the tiles of a slot, and its first words with a mouse. */
function hintsOf(
	kind: FlairKind,
	covered: boolean
): { hint: string; mouseHint?: string } {
	if (kind === "siteTheme") {
		return { hint: "Only you see it. Locked items say how to get them." };
	}
	return covered
		? {
				hint: "Your profile theme brings its own. Pick an item to wear it on top.",
			}
		: {
				hint: "Locked items say how to get them.",
				mouseHint: "Point at an item to try it on.",
			};
}

/**
 * The tiles of one flair kind in the picker: the empty slot, then the items
 * the listing rule lists (listedFlairOfKind), owned first, each in catalogue
 * order. A locked tile says how to get it. `onTry` gets the id pointed at
 * (null for the empty slot), undefined when the pointer leaves.
 */
export function FlairChoices({
	designs,
	kind,
	owned,
	equipped,
	pending,
	owner,
	onKeep,
	onPick,
	onLocked,
	onTry,
}: {
	/** Tiles of the player's own themes, after the empty slot (#1947). */
	designs?: ReactNode;
	kind: FlairKind;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending: boolean;
	/** SteamID64 the pictures are drawn for. */
	owner: string;
	/** The player's own design, which is worn already, was pressed (#1630). */
	onKeep?: () => void;
	onPick: (itemId: string | null) => void;
	onLocked: (note: LockedNote) => void;
	onTry: (itemId: string | null | undefined) => void;
}) {
	const items = listedFlairOfKind(kind, owned);
	const worn = shownFlair(equipped)[kind];
	const ownDesign =
		worn && isOwnPieceId(worn) ? findFlairItem(worn) : undefined;
	const sorted = [
		...items.filter((i) => owned.has(i.id)),
		...items.filter((i) => !owned.has(i.id)),
	];
	return (
		// On a phone the drawer scrolls, not a box inside it; the side room is for
		// the ring of the chosen tile.
		<div className="-mx-1 flex flex-wrap gap-x-1.5 gap-y-2 px-1 pt-1 sm:gap-x-2 md:max-h-[44vh] md:overflow-y-auto">
			<ChoiceTile
				disabled={pending}
				name="Empty slot"
				onClick={() => onPick(null)}
				onTry={(on) => onTry(on ? null : undefined)}
				selected={worn === undefined}
			>
				<CircleSlashIcon className="size-6 text-muted-foreground" />
			</ChoiceTile>
			{designs}
			{ownDesign ? (
				<ChoiceTile
					disabled={pending}
					name="Your design"
					onClick={() => onKeep?.()}
					onTry={(on) => onTry(on ? ownDesign.id : undefined)}
					selected
				>
					<FlairPicture item={ownDesign} kind={kind} owner={owner} />
				</ChoiceTile>
			) : null}
			{sorted.map((item) => {
				const mine = owned.has(item.id);
				return (
					<ChoiceTile
						disabled={pending}
						key={item.id}
						locked={!mine}
						lockText={mine ? undefined : lockedLabel(item)}
						name={plainText(item.name)}
						onClick={() =>
							mine ? onPick(item.id) : onLocked(flairLockedNote(item))
						}
						onTry={(on) => onTry(on ? item.id : undefined)}
						quality={item.quality}
						selected={worn === item.id}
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
	onClose,
	onEquip,
	onWardrobe,
	wardrobeEquipped,
	wardrobeOwned,
}: {
	slot: LookSlot | null;
	self: FlairSelf;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending: boolean;
	onClose: () => void;
	onEquip: (kind: FlairKind, itemId: string | null) => void;
	onWardrobe: (kind: WardrobeKind, itemId: string | null) => void;
	/** The Wardrobe items the player wears and owns (GET /api/wardrobe). */
	wardrobeEquipped: WardrobeLoadout;
	wardrobeOwned: ReadonlySet<string>;
}) {
	const [trying, setTrying] = useState<Trying>();
	const [note, setNote] = useState<LockedNote | null>(null);
	const shopItem = useItemView();
	const popup = useRef<HTMLDivElement>(null);
	/** The worn tile: focus tries an item on, so "Empty slot" took it off. */
	const startAt = () =>
		popup.current?.querySelector<HTMLElement>("button[aria-pressed=true]") ??
		true;
	const close = () => {
		shopItem.close();
		setTrying(undefined);
		setNote(null);
		onClose();
	};
	let body: ReactNode = null;
	if (slot?.source === "flair") {
		const { kind } = slot;
		body = (
			<>
				<SlotPreview
					equipped={equipped}
					kind={kind}
					note={note}
					self={self}
					trying={trying}
				/>
				<FlairChoices
					designs={
						kind === "siteTheme" || kind === "theme" ? (
							<DesignTiles
								kind={kind}
								onDone={close}
								onTry={(design) =>
									setTrying(design && { design, id: OWN_ID[kind], kind })
								}
								worn={designIn(equipped, kind)}
							/>
						) : null
					}
					equipped={equipped}
					kind={kind}
					onKeep={close}
					onLocked={setNote}
					onPick={(id) => {
						onEquip(kind, id);
						close();
					}}
					onTry={(id) => setTrying(id === undefined ? undefined : { id, kind })}
					owned={owned}
					owner={self.steamId}
					pending={pending}
				/>
				<DesignLink editing={opensInDesigner(equipped, kind)} kind={kind} />
				<NoteBar
					{...hintsOf(kind, themeHides(equipped, kind))}
					note={openNote(note, owned)}
					onBuy={shopItem.open}
				/>
			</>
		);
	} else if (slot?.source === "wardrobe") {
		const { kind } = slot;
		const mine = [...wardrobeOwned].some((id) =>
			inLookSlot(wardrobeKindOf(id), kind)
		);
		/** A pose goes on or comes off as the kind it is stored as. */
		const wear = (id: string | null) => {
			const stored = wardrobeKindOf(
				id ?? wornLook(wardrobeEquipped, kind) ?? ""
			);
			if (stored) {
				onWardrobe(stored, id);
			}
			close();
		};
		body = (
			<>
				<WardrobeChoices
					equipped={wardrobeEquipped}
					key={kind}
					kind={kind}
					onLocked={setNote}
					onPick={wear}
					owned={wardrobeOwned}
					pending={pending}
				/>
				<NoteBar
					note={
						openNote(note, wardrobeOwned) ??
						(mine ? wardrobeHint(kind) : WARDROBE_HINT)
					}
					onBuy={shopItem.open}
				/>
			</>
		);
	}
	return (
		<Dialog
			onOpenChange={(open) => (open ? null : close())}
			open={Boolean(slot)}
		>
			<DialogContent
				className={cn("sm:max-w-2xl", shopItem.contentClass)}
				initialFocus={startAt}
				ref={popup}
			>
				{shopItem.opened ? null : (
					<DialogHeader>
						<DialogTitle>Select item to wear</DialogTitle>
						<DialogDescription>
							{slot ? slotLine(slot) : null}
						</DialogDescription>
					</DialogHeader>
				)}
				{body}
				{shopItem.view}
			</DialogContent>
		</Dialog>
	);
}
