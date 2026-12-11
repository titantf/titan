import { plainText } from "@hype/contracts/colour-codes";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { formatCredits } from "@/lib/format";
import type { CasinoItem } from "./types";

/** Small item thumbnail with a tooltip (quality, name, description, price). */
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
				<span className="bg-background/80 absolute inset-x-0 bottom-0 truncate px-1 text-center font-mono text-[10px] tabular-nums">
					{formatCredits(item.price)}
				</span>
			) : null}
		</>
	);
	const classes = cn(
		"item-frame relative shrink-0 overflow-hidden",
		dims,
		selected && "ring-foreground ring-2",
		onClick && "cursor-pointer",
		className
	);
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					onClick ? (
						<button
							className={classes}
							onClick={onClick}
							type="button"
							{...itemFrame(item.quality)}
						/>
					) : (
						<span className={classes} {...itemFrame(item.quality)} />
					)
				}
			>
				{content}
			</TooltipTrigger>
			<TooltipContent className="max-w-64">
				<div className="space-y-1">
					<p className="font-medium">
						{item.quality} <ColouredText text={item.name} />
					</p>
					{item.description ? (
						<p className="text-xs opacity-80">{item.description}</p>
					) : null}
					<p className="font-mono text-xs">{formatCredits(item.price)}</p>
				</div>
			</TooltipContent>
		</Tooltip>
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
