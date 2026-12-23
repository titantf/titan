"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { unusualName } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import {
	type ReactNode,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";
import { UnusualMark } from "@/components/items/unusual-mark";
import { ColouredText } from "@/components/name-tags/coloured-text";

import type { PickerItem } from "./model";

/** Tiles drawn at first and added each time the end of the grid comes near. */
const CHUNK = 60;

/** The tile grid: as many columns as fit, never sideways scroll. */
export const PICKER_GRID =
	"grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] sm:gap-2";

function PickerTile<T extends PickerItem>({
	item,
	picked,
	meta,
	onToggle,
}: {
	item: T;
	picked: boolean;
	meta?: ReactNode;
	onToggle: () => void;
}) {
	const reasonId = useId();
	const blocked = Boolean(item.blocked);
	return (
		<button
			aria-describedby={blocked ? reasonId : undefined}
			aria-disabled={blocked || undefined}
			aria-pressed={blocked ? undefined : picked}
			className={cn(
				"relative flex w-full min-w-0 flex-col gap-1 rounded-xl p-1 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:rounded-2xl sm:p-1.5",
				blocked && "cursor-not-allowed",
				!blocked && (picked ? "bg-brand/20" : "hover:bg-tint")
			)}
			onClick={blocked ? undefined : onToggle}
			type="button"
		>
			<span
				className={cn(
					"item-frame relative flex aspect-square items-center justify-center overflow-hidden rounded-lg sm:rounded-xl",
					blocked && "opacity-45 grayscale"
				)}
				{...itemFrame(item.quality)}
			>
				<ItemImg
					alt={unusualName(
						item.unusual,
						`${item.quality} ${plainText(item.name)}`
					)}
					className="p-1.5"
					effect={{ fn: item.function, type: item.type }}
					image={item.image}
					preview={{
						function: item.function ?? null,
						image: item.image,
						itemId: item.itemId ?? null,
						name: item.name,
						quality: item.quality,
						type: item.type ?? null,
						unusual: item.unusual ?? null,
						wear: item.wear ?? null,
					}}
					quality={item.quality}
				/>
				{item.unusual ? (
					<UnusualMark
						className="absolute bottom-1 left-1"
						unusual={item.unusual}
					/>
				) : null}
			</span>
			<span
				className={cn(
					"line-clamp-2 font-medium text-xs leading-tight",
					blocked && "text-muted-foreground"
				)}
			>
				<ColouredText text={item.name} />
			</span>
			{meta ? (
				<span className="text-muted-foreground text-xs tabular-nums">
					{meta}
				</span>
			) : null}
			{blocked ? (
				<span
					className="line-clamp-3 text-[11px] text-muted-foreground leading-tight"
					id={reasonId}
				>
					{item.blocked}
				</span>
			) : null}
			{item.count && item.count > 1 ? (
				<span className="absolute top-2 left-2 rounded-md bg-background/90 px-1 text-[10px] tabular-nums">
					x{item.count}
				</span>
			) : null}
			{picked ? (
				<span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground">
					<CheckIcon aria-hidden="true" className="size-3.5" />
				</span>
			) : null}
		</button>
	);
}

/**
 * The picker's tiles. A big inventory draws CHUNK tiles at a time as the
 * end of the grid scrolls near, so thousands of items stay fast.
 */
export function PickerGrid<T extends PickerItem>({
	blockedAction,
	items,
	picked,
	onToggle,
	meta,
	className,
}: {
	/** Under a blocked tile, which takes no tap itself. */
	blockedAction?: (item: T) => ReactNode;
	items: readonly T[];
	picked: ReadonlySet<string>;
	onToggle: (item: T) => void;
	/** A line under the name (the value, a count). */
	meta?: (item: T) => ReactNode;
	className?: string;
}) {
	const [shown, setShown] = useState(CHUNK);
	const end = useRef<HTMLLIElement>(null);
	const more = shown < items.length;
	// A new search or filter starts from the top again. Picking a tile
	// rebuilds the list with the same items, so that keeps the place.
	const listKey = useMemo(
		() => items.map((item) => item.id).join("\n"),
		[items]
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset on a new list
	useEffect(() => setShown(CHUNK), [listKey]);
	// A fresh observer after each chunk reports at once when the end is
	// still near (a tall screen), so the grid keeps filling.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-observe per chunk
	useEffect(() => {
		const node = end.current;
		if (!(node && more)) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					setShown((n) => n + CHUNK);
				}
			},
			{ rootMargin: "600px 0px" }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [more, shown]);
	return (
		<ul className={cn(PICKER_GRID, className)}>
			{items.slice(0, shown).map((item) => (
				<li className="min-w-0" key={item.id}>
					<PickerTile
						item={item}
						meta={meta?.(item)}
						onToggle={() => onToggle(item)}
						picked={picked.has(item.id)}
					/>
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
