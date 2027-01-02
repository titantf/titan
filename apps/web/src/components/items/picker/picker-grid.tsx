"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { styledName } from "@hype/contracts/item-styles";
import { namedOr } from "@hype/contracts/item-tags";
import { qualityName } from "@hype/contracts/quality-name";
import { SHINY_LABEL, shinyName } from "@hype/contracts/shiny";
import { strangePrefix } from "@hype/contracts/strange";
import { unusualName } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, MinusIcon } from "lucide-react";
import { type ReactNode, useId } from "react";

import { withCurrency } from "@/components/core/currency-amount";
import { brokenArt } from "@/components/items/broken-mark";
import {
	InsideMark,
	insideName,
	PresentMark,
} from "@/components/items/inside-mark";
import { itemFrame } from "@/components/items/item-image";
import { ItemPicture } from "@/components/items/item-picture";
import { asPresent, insideOf } from "@/components/items/present";
import { TileSound } from "@/components/items/preview/tile-sound";
import { ShinyMark } from "@/components/items/shiny-mark";
import { WearMark } from "@/components/items/weapon-wear";
import { ColouredText } from "@/components/name-tags/coloured-text";
import {
	type KnownStats,
	PetStatBars,
	PetStatLegend,
} from "@/components/pets/pet-stat-bars";

import type { PickerItem } from "./model";
import { useChunks } from "./use-chunks";

/** The tile grid: as many columns as fit, never sideways scroll. */
export const PICKER_GRID =
	"grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] sm:gap-2";

/**
 * Picking several copies of one item: a tap adds one, and the chip on a picked
 * tile takes one back.
 */
export interface PickerSteps<T extends PickerItem> {
	countOf: (item: T) => number;
	onTakeOne: (item: T) => void;
}

function TakeOneChip({
	count,
	name,
	onTakeOne,
}: {
	count: number;
	name: string;
	onTakeOne: () => void;
}) {
	return (
		<button
			aria-label={`Take out one ${plainText(name)}, ${count} picked`}
			className="absolute top-1.5 right-1.5 flex h-6 min-w-6 items-center gap-0.5 rounded-full bg-brand pr-2 pl-1 font-bold text-brand-foreground text-xs tabular-nums shadow-sm outline-none after:absolute after:-inset-2 hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring"
			onClick={onTakeOne}
			type="button"
		>
			<MinusIcon aria-hidden="true" className="size-3.5" strokeWidth={3} />
			{count}
		</button>
	);
}

/**
 * The name, what is inside a present you wrapped, and the Unusual effect, all
 * whole: on a touch screen no other place says them, a tap picks the item.
 */
function TileName({ blocked, item }: { blocked: boolean; item: PickerItem }) {
	const shown = asPresent(item);
	const inside = insideOf(item);
	return (
		<>
			<span
				className={cn(
					"wrap-anywhere font-medium text-xs leading-tight",
					blocked && "text-muted-foreground"
				)}
			>
				{shown.shiny ? `${SHINY_LABEL} ` : null}
				{strangePrefix(shown.strange, shown.customName)}
				{shown.unusual ? "Unusual " : null}
				<ColouredText text={namedOr(shown.name, shown.customName)} />
			</span>
			{inside ? (
				<span className="wrap-anywhere text-[11px] text-muted-foreground leading-tight">
					Inside: {insideName(inside)}
				</span>
			) : null}
			{shown.unusual ? (
				<span className="font-medium text-[#8650AC] text-[11px] leading-tight dark:text-[#C9A7E0]">
					{shown.unusual.name}
				</span>
			) : null}
		</>
	);
}

/** Who the stats of a pet in the list are compared with. */
const THE_PICKED = "the best you picked";

interface PickedPet {
	id: string;
	stats: KnownStats;
}

/** The stats of the pets among these that are picked. */
const pickedPets = (
	items: readonly PickerItem[],
	picked: ReadonlySet<string>
): PickedPet[] =>
	picked.size === 0
		? []
		: items.flatMap((item) => {
				const stats = picked.has(item.id) && asPresent(item).pet?.stats;
				return stats ? [{ id: item.id, stats }] : [];
			});

/** What lies on the picture: the Shiny mark, the durability and the gift marks. */
function TileMarks({ item }: { item: PickerItem }) {
	const { shiny, wear } = asPresent(item);
	const inside = insideOf(item);
	return (
		<>
			{wear && !item.wrap ? <WearMark wear={wear} /> : null}
			{/* The count has the corner: the star goes under it. */}
			<ShinyMark
				shiny={shiny}
				starClassName={item.count && item.count > 1 ? "top-5" : undefined}
			/>
			{/* The check of a picked tile goes over the gift mark. */}
			{item.wrap ? <PresentMark /> : null}
			{inside ? <InsideMark item={inside} /> : null}
		</>
	);
}

function PickerTile<T extends PickerItem>({
	counted,
	item,
	picked,
	meta,
	onLook,
	onToggle,
	pets,
}: {
	/** A tap adds a copy; TakeOneChip shows how many instead of the check. */
	counted: boolean;
	item: T;
	picked: boolean;
	meta?: ReactNode;
	onLook?: (on: boolean) => void;
	onToggle: () => void;
	/** The picked pets: this one is compared with the others of them. */
	pets: readonly PickedPet[];
}) {
	const reasonId = useId();
	const blocked = Boolean(item.blocked);
	const shown = asPresent(item);
	return (
		<button
			aria-describedby={blocked ? reasonId : undefined}
			aria-disabled={blocked || undefined}
			aria-pressed={blocked || counted ? undefined : picked}
			className={cn(
				"relative flex w-full min-w-0 flex-col gap-1 rounded-xl p-1 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:rounded-2xl sm:p-1.5",
				blocked && "cursor-not-allowed",
				!blocked && (picked ? "bg-brand/20" : "hover:bg-tint")
			)}
			onBlur={() => onLook?.(false)}
			onClick={blocked ? undefined : onToggle}
			onFocus={() => onLook?.(true)}
			onPointerEnter={(event) =>
				event.pointerType === "touch" ? undefined : onLook?.(true)
			}
			onPointerLeave={() => onLook?.(false)}
			type="button"
		>
			<span
				className={cn(
					"item-frame relative flex aspect-square items-center justify-center overflow-hidden rounded-lg sm:rounded-xl",
					blocked && "opacity-45 grayscale"
				)}
				{...itemFrame(shown.quality, { unusual: shown.unusual })}
			>
				<ItemPicture
					alt={shinyName(
						shown.shiny,
						unusualName(
							shown.unusual,
							qualityName(
								shown.quality,
								styledName(
									plainText(shown.name),
									shown.styles,
									shown.customName
								)
							)
						)
					)}
					className={cn("p-1.5", brokenArt(shown.wear))}
					item={{ ...item, itemId: item.itemId ?? null }}
				/>
				<TileMarks item={item} />
			</span>
			<TileName blocked={blocked} item={item} />
			{meta ? (
				<span className="text-muted-foreground text-xs tabular-nums">
					{meta}
				</span>
			) : null}
			{shown.pet ? (
				<PetStatBars
					against={{
						pets: pets
							.filter(({ id }) => id !== item.id)
							.map(({ stats }) => stats),
						who: THE_PICKED,
					}}
					compact
					stats={shown.pet.stats}
				/>
			) : null}
			{blocked ? (
				<span
					className="line-clamp-3 text-[11px] text-muted-foreground leading-tight"
					id={reasonId}
				>
					{withCurrency(item.blocked)}
				</span>
			) : null}
			{item.count && item.count > 1 ? (
				<span className="absolute top-2 left-2 rounded-md bg-background/90 px-1 text-[10px] tabular-nums">
					x{item.count}
				</span>
			) : null}
			{picked && !counted ? (
				<span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground">
					<CheckIcon aria-hidden="true" className="size-3.5" />
				</span>
			) : null}
		</button>
	);
}

/**
 * The picker's tiles. A big inventory draws them in chunks as the end of the
 * grid scrolls near (useChunks), so thousands of items stay fast.
 */
export function PickerGrid<T extends PickerItem>({
	all,
	blockedAction,
	items,
	picked,
	onLook,
	onToggle,
	meta,
	steps,
	className,
}: {
	/** Everything to pick from, when `items` are only what a search found. */
	all?: readonly T[] | null;
	/** Under a blocked tile, which takes no tap itself. */
	blockedAction?: (item: T) => ReactNode;
	items: readonly T[];
	picked: ReadonlySet<string>;
	/** The mouse or the keyboard is on an item, or left it (null). */
	onLook?: (item: T | null) => void;
	onToggle: (item: T) => void;
	/** A line under the name (the value, a count). */
	meta?: (item: T) => ReactNode;
	/** Several copies of one item can be picked. */
	steps?: PickerSteps<T>;
	className?: string;
}) {
	const { end, more, shown } = useChunks<HTMLLIElement, T>(items);
	const pets = pickedPets(all ?? items, picked);
	// Before the first pick too: tiles that move under a finger get the wrong tap.
	const compares =
		items.length > 1 && items.every((item) => asPresent(item).pet?.stats);
	return (
		<ul className={cn(PICKER_GRID, className)}>
			{compares ? (
				<li className="col-span-full px-1">
					<PetStatLegend who={THE_PICKED} />
				</li>
			) : null}
			{shown.map((item) => (
				<li className="relative min-w-0" key={item.id}>
					<PickerTile
						counted={Boolean(steps)}
						item={item}
						meta={meta?.(item)}
						onLook={(on) => onLook?.(on ? item : null)}
						onToggle={() => onToggle(item)}
						pets={pets}
						picked={picked.has(item.id)}
					/>
					{/* The place of the picture: the tile's own padding around it. */}
					<TileSound
						className="inset-x-1 top-1 sm:inset-x-1.5 sm:top-1.5"
						item={{ ...item, itemId: item.itemId ?? null }}
					/>
					{steps && picked.has(item.id) ? (
						<TakeOneChip
							count={steps.countOf(item)}
							name={item.name}
							onTakeOne={() => steps.onTakeOne(item)}
						/>
					) : null}
					{item.blocked && blockedAction ? (
						<div className="px-1 pb-1 sm:px-1.5">{blockedAction(item)}</div>
					) : null}
				</li>
			))}
			{more ? (
				<li aria-hidden="true" className="col-span-full h-px" ref={end} />
			) : null}
		</ul>
	);
}
