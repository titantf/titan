"use client";

import type { SantaGiftableItem } from "@hype/contracts/secret-santa";
import { cn } from "@hype/ui/lib/utils";
import { Credits } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { SKULLET_BLOCK, useIsSample } from "@/components/site/skullet";

/** One copy: its art in the quality frame, its name and shop value. */
export function GiftItem({
	item,
	className,
	onDesk = false,
	artOnly = false,
}: {
	item: SantaGiftableItem;
	className?: string;
	/** Drawn on the dark desk: the value takes the desk's soft ink. */
	onDesk?: boolean;
	/** Only the framed art (the gift tray). */
	artOnly?: boolean;
}) {
	const isSample = useIsSample();
	return (
		<span className={cn("flex min-w-0 flex-col gap-1.5", className)}>
			{isSample ? (
				<span className="aspect-square rounded-xl" {...SKULLET_BLOCK} />
			) : (
				<ItemTile className="rounded-xl" item={item} size="fill" />
			)}
			{artOnly ? null : (
				<>
					<span className="line-clamp-2 font-medium text-xs leading-tight">
						<ColouredText text={item.name} />
					</span>
					<span
						className={cn(
							"text-xs tabular-nums",
							onDesk ? "sd-desk-soft" : "text-muted-foreground"
						)}
					>
						{item.itemId ? <Credits cents={item.valueCents} /> : null}
					</span>
				</>
			)}
		</span>
	);
}
