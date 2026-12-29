// The two sides of a trade as TF2 Outpost drew them: a row of item pictures.
// A wanted item says how many of it, wanted offers are a plate of the trader's
// own words.

import {
	type DescribedItem,
	type ItemSpec,
	specNotes,
	type Want,
} from "@hype/contracts/tf2-trading";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import type { Tf2Look } from "@/components/items/preview/tf2-lines";
import { Tf2ItemTile } from "@/components/items/tf2-item-tile";
import { TapTip } from "@/components/mvm/options/tip";

import { PriceNote, PriceTag, priceWords } from "./item-price";
import { qualityColor } from "./qualities";
import { KindMark } from "./trade-kind";

/** The side of one item tile; plates beside it take the same height. */
export const TILE = "w-14 shrink-0 sm:w-16";
const PLATE =
	"flex h-14 shrink-0 flex-col items-center justify-center rounded-[min(16%,15px)] bg-muted px-3 text-center leading-none sm:h-16";

/** "3x Refined Metal"; one of an item is just its name. */
export function countedName(name: string, quantity: number): string {
	return quantity > 1 ? `${quantity}x ${name}` : name;
}

/** An Unusual has the border of every Unusual on the site. Its marks are left
 * out: the corner they take has the "TF2" mark here. */
const unusualLook = ({ effect, quality }: ItemSpec): Tf2Look | undefined =>
	effect !== undefined || quality === "unusual"
		? { effect: "Unusual" }
		: undefined;

/**
 * One item of a trade: its picture in its quality colour, named on hover, or
 * by a tap where the tile has nothing else to do.
 */
export function TradeItem({
	className,
	item,
	onChange,
	quantity = 1,
}: {
	className?: string;
	item: DescribedItem;
	/** Opens what can be changed about it; the tile is then a real button. */
	onChange?: () => void;
	quantity?: number;
}) {
	const tone = qualityColor(item.spec.quality);
	const notes = specNotes(item.spec);
	const name = countedName(item.name, quantity);
	const { price } = item;
	const worth = price ? [`worth ${priceWords(price, quantity)}`] : [];
	const label = [name, ...notes, ...worth].join(", ");
	const about = (
		<>
			<p
				className="font-semibold"
				// Mixed with the tooltip's own text colour, so it reads in every theme.
				style={{
					color: `color-mix(in oklab, ${tone} 60%, var(--background))`,
				}}
			>
				{name}
			</p>
			{notes.length > 0 ? (
				<p className="text-xs opacity-80">{notes.join(" · ")}</p>
			) : null}
			{price ? <PriceNote price={price} quantity={quantity} /> : null}
		</>
	);
	// A button so the keyboard reaches the item's name and full price: they are
	// only written in the tooltip.
	const tile = (
		<button
			aria-label={onChange ? `Change ${label}` : label}
			className={cn(
				TILE,
				"rounded-[min(16%,15px)] outline-none focus-visible:ring-3 focus-visible:ring-ring",
				onChange ? "cursor-pointer" : "cursor-default",
				className
			)}
			onClick={onChange}
			type="button"
		>
			<Tf2ItemTile
				badge={<KindMark kind="tf2" />}
				look={unusualLook(item.spec)}
				paint={item.spec.paint}
				quantity={quantity}
				src={item.iconUrl}
				tone={tone}
			/>
			{price ? <PriceTag price={price} quantity={quantity} /> : null}
		</button>
	);
	// A tap that changes the item keeps doing that.
	return onChange ? (
		<Tooltip>
			<TooltipTrigger render={tile} />
			<TooltipContent className="max-w-64">{about}</TooltipContent>
		</Tooltip>
	) : (
		<TapTip className="max-w-64" tip={about}>
			{tile}
		</TapTip>
	);
}

/** What else they take, in their own words: "any craft hat". */
export function OffersPlate({ text }: { text: string }) {
	return (
		<span
			className={cn(
				PLATE,
				"max-w-56 items-start text-left font-medium text-sm leading-snug"
			)}
		>
			<span className="line-clamp-2 break-words">{text}</span>
		</span>
	);
}

export function WantTile({ want }: { want: Want }) {
	if (want.kind === "item") {
		return <TradeItem item={want.item} quantity={want.quantity} />;
	}
	return <OffersPlate text={want.text} />;
}

/** One side of a trade, named for screen readers; it wraps when it is long. */
export function TradeSide({
	children,
	name,
	total,
}: {
	children: ReactNode;
	name: string;
	/** What the side comes to, under its items. */
	total?: ReactNode;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields
		<div aria-label={name} className="min-w-0" role="group">
			<div className="flex flex-wrap items-start gap-1.5">{children}</div>
			{total}
		</div>
	);
}
