import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { Credits } from "@/components/core/num";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { ItemHover } from "@/components/items/preview/item-hover";
import type { CasinoItem } from "./types";

/** Small item thumbnail that opens the item preview card (with its price). */
export function ItemTile({
	item,
	size = "sm",
	className,
	selected,
	onClick,
}: {
	item: CasinoItem;
	size?: "xs" | "sm" | "md";
	className?: string;
	selected?: boolean;
	onClick?: () => void;
}) {
	const dims = { md: "size-20", sm: "size-12", xs: "size-8" }[size];
	const content = (
		<>
			<ItemImg
				alt={plainText(item.name)}
				className="p-1"
				image={item.image}
				quality={item.quality}
				size={80}
			/>
			{size === "md" ? (
				<span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1 text-center font-mono text-[10px] tabular-nums">
					<Credits cents={item.price} />
				</span>
			) : null}
		</>
	);
	const classes = cn(
		"item-frame relative shrink-0 overflow-hidden",
		dims,
		selected && "ring-2 ring-foreground",
		onClick && "cursor-pointer",
		className
	);
	// `item.id` is the staked copy, not the item definition, so the preview
	// card shows the fields the casino sends (no catalog lookup).
	return (
		<ItemHover
			item={{
				description: item.description,
				extra: (
					<p className="tabular-nums">
						<Credits cents={item.price} />
					</p>
				),
				image: item.image,
				name: item.name,
				quality: item.quality,
				type: item.type || null,
			}}
			label={`${item.quality} ${plainText(item.name)}`}
			render={
				onClick ? (
					<button
						className={classes}
						onClick={onClick}
						type="button"
						{...itemFrame(item.quality)}
					>
						{content}
					</button>
				) : (
					<span className={classes} {...itemFrame(item.quality)}>
						{content}
					</span>
				)
			}
		/>
	);
}

/** Row of item tiles with an overflow counter. */
export function ItemStrip({
	items,
	max = 8,
	size = "xs",
}: {
	items: CasinoItem[];
	max?: number;
	size?: "xs" | "sm";
}) {
	const shown = items.slice(0, max);
	return (
		<div className="flex flex-wrap items-center gap-1">
			{shown.map((item) => (
				<ItemTile item={item} key={item.id} size={size} />
			))}
			{items.length > max ? (
				<span className="text-muted-foreground text-xs">
					+{items.length - max}
				</span>
			) : null}
		</div>
	);
}
