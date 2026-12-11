// The two sides of a trade as TF2 Outpost drew them: a row of item pictures.
// A wanted price is a plate of keys and metal, wanted offers a plate of the
// trader's own words.

import type { DescribedItem, Price, Want } from "@hype/contracts/tf2-trading";
import { scrapToRefined } from "@hype/contracts/tf2-trading";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { qualityColor, specNotes } from "./qualities";
import { TradeTile } from "./trade-tile";

/** The side of one item tile; plates beside it take the same height. */
export const TILE = "w-14 shrink-0 sm:w-16";
const PLATE =
	"flex h-14 shrink-0 flex-col items-center justify-center rounded-[min(16%,15px)] bg-muted px-3 text-center leading-none sm:h-16";

/** One item of a trade: its picture in its quality colour, named on hover. */
export function TradeItem({
	className,
	item,
}: {
	className?: string;
	item: DescribedItem;
}) {
	const tone = qualityColor(item.spec.quality);
	const notes = specNotes(item.spec);
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					// A button so the keyboard reaches the item's name: it is
					// only written in the tooltip.
					<button
						aria-label={[item.name, ...notes].join(", ")}
						className={cn(
							TILE,
							"focus-visible:ring-ring cursor-default rounded-[min(16%,15px)] outline-none focus-visible:ring-3",
							className
						)}
						type="button"
					/>
				}
			>
				<TradeTile paint={item.spec.paint} src={item.iconUrl} tone={tone} />
			</TooltipTrigger>
			<TooltipContent className="max-w-64">
				<p className="font-semibold" style={{ color: tone }}>
					{item.name}
				</p>
				{notes.length > 0 ? (
					<p className="text-xs opacity-80">{notes.join(" · ")}</p>
				) : null}
			</TooltipContent>
		</Tooltip>
	);
}

function Amount({ children, unit }: { children: ReactNode; unit: string }) {
	return (
		<span className={cn(PLATE, "min-w-14 sm:min-w-16")}>
			<b className="font-display text-xl font-extrabold tabular-nums">
				{children}
			</b>
			<span className="text-muted-foreground mt-1 text-xs font-medium">
				{unit}
			</span>
		</span>
	);
}

/** Keys and metal as traders write them: "2 keys", "1.33 ref". */
export function PricePlates({ price }: { price: Price }) {
	return (
		<>
			{price.keys > 0 ? (
				<Amount unit={price.keys === 1 ? "key" : "keys"}>{price.keys}</Amount>
			) : null}
			{price.scrap > 0 ? (
				<Amount unit="ref">{scrapToRefined(price.scrap)}</Amount>
			) : null}
		</>
	);
}

/** What else they take, in their own words: "any craft hat". */
export function OffersPlate({ text }: { text: string }) {
	return (
		<span
			className={cn(
				PLATE,
				"max-w-56 items-start text-left text-sm leading-snug font-medium"
			)}
		>
			<span className="line-clamp-2 break-words">{text}</span>
		</span>
	);
}

export function WantTile({ want }: { want: Want }) {
	if (want.kind === "item") {
		return <TradeItem item={want.item} />;
	}
	if (want.kind === "currency") {
		return <PricePlates price={want.price} />;
	}
	return <OffersPlate text={want.text} />;
}

/** One side of a trade, named for screen readers; it wraps when it is long. */
export function TradeSide({
	children,
	name,
}: {
	children: ReactNode;
	name: string;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields
		<div
			aria-label={name}
			className="flex min-w-0 flex-wrap items-center gap-1.5"
			role="group"
		>
			{children}
		</div>
	);
}
