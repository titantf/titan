"use client";

import type { StaffItemRow } from "@hype/contracts/staff-items";
import { Checkbox } from "@hype/ui/components/checkbox";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { countLabel } from "@/lib/format";

import { ItemPrice, ItemStatePill } from "./item-bits";
import { artColor, itemHref, staffRowPreview } from "./items-table";

/**
 * Card grid of items: the art large in its quality frame, for scanning by
 * eye. Each card is a link to the editor; the checkbox (owner role) selects
 * it for the bulk actions.
 */
export function ItemsGrid({
	items,
	selected,
	onToggle,
}: {
	items: StaffItemRow[];
	selected?: ReadonlySet<string>;
	onToggle?: (id: string) => void;
}) {
	const selectable = Boolean(selected && onToggle);
	return (
		<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
			{items.map((item) => {
				const isSelected = selected?.has(item.id) ?? false;
				return (
					<li className="relative" key={item.id}>
						<Link
							className={cn(
								"item-frame flex h-full flex-col gap-2 rounded-lg bg-card p-2 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring",
								isSelected && "bg-brand/12 hover:bg-brand/12"
							)}
							href={itemHref(item.id)}
							prefetch={false}
							{...itemFrame(item.quality)}
						>
							<span className="flex aspect-square items-center justify-center overflow-hidden rounded-md p-3">
								<ItemImg
									alt={item.name}
									color={artColor(item)}
									image={item.image}
									preview={staffRowPreview(item)}
									quality={item.quality}
									size={160}
								/>
							</span>
							<span className="min-w-0 space-y-1 px-0.5">
								<span className="block truncate font-medium text-sm">
									{item.name}
								</span>
								<QualityTag quality={item.quality} />
								<span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
									<ItemPrice
										fn={item.function}
										price={item.price}
										sale={item.sale}
										salePrice={item.salePrice}
									/>
									<span className="text-muted-foreground text-xs tabular-nums">
										{countLabel(item.owned, "copy", "copies")} owned
									</span>
								</span>
								<ItemStatePill className="mt-0.5" item={item} />
							</span>
						</Link>
						{selectable ? (
							<span className="absolute top-2 left-2 flex rounded-md bg-card/90 p-1">
								<Checkbox
									aria-label={`Select ${item.name}`}
									checked={isSelected}
									onCheckedChange={() => onToggle?.(item.id)}
								/>
							</span>
						) : null}
					</li>
				);
			})}
		</ul>
	);
}
