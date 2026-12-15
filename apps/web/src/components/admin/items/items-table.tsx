"use client";

import type { StaffItemRow } from "@hype/contracts/staff-items";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { StarIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Num } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import type { PreviewItem } from "@/components/items/preview/preview-data";

import { ItemPrice, ItemStatePill, ItemThumb } from "./item-bits";

export const itemHref = (id: string) => `/admin/items/${id}` as Route;

/** The colour a name tag or dye is drawn with, when its function is one. */
export const artColor = (item: { function: string; group: string }) =>
	item.group === "cosmetic" ? item.function : null;

/** The preview card of a row: the rest (description) comes from the catalog. */
export const staffRowPreview = (item: StaffItemRow): PreviewItem => ({
	function: item.function,
	image: item.image,
	itemId: item.id,
	name: item.name,
	quality: item.quality,
	type: item.type,
});

/**
 * Dense table of items. A click anywhere on a row opens the editor; the name
 * is a real link for the keyboard. `selected` and `onToggle` add the
 * checkboxes of the bulk actions (owner role only).
 */
export function ItemsTable({
	items,
	selected,
	onToggle,
	onToggleAll,
}: {
	items: StaffItemRow[];
	selected?: ReadonlySet<string>;
	onToggle?: (id: string) => void;
	onToggleAll?: (checked: boolean) => void;
}) {
	const router = useRouter();
	const selectable = Boolean(selected && onToggle);
	const allChecked =
		selectable && items.length > 0 && items.every((i) => selected?.has(i.id));
	return (
		<Table>
			<TableHeader>
				<TableRow>
					{selectable ? (
						<TableHead className="w-10">
							<Checkbox
								aria-label="Select every item on this page"
								checked={allChecked}
								onCheckedChange={(checked) => onToggleAll?.(checked === true)}
							/>
						</TableHead>
					) : null}
					<TableHead>Item</TableHead>
					<TableHead className="hidden md:table-cell">Type</TableHead>
					<TableHead className="hidden md:table-cell">Quality</TableHead>
					<TableHead className="hidden text-right sm:table-cell">
						Price
					</TableHead>
					<TableHead className="hidden text-right lg:table-cell">
						Owned
					</TableHead>
					<TableHead className="hidden text-right lg:table-cell">
						Listed
					</TableHead>
					<TableHead className="hidden text-right lg:table-cell">
						Sold
					</TableHead>
					<TableHead>State</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{items.map((item) => (
					<TableRow
						className="cursor-pointer"
						data-state={selected?.has(item.id) ? "selected" : undefined}
						key={item.id}
						onClick={() => router.push(itemHref(item.id))}
					>
						{selectable ? (
							<TableCell onClick={(e) => e.stopPropagation()}>
								<Checkbox
									aria-label={`Select ${item.name}`}
									checked={selected?.has(item.id) ?? false}
									onCheckedChange={() => onToggle?.(item.id)}
								/>
							</TableCell>
						) : null}
						<TableCell>
							<div className="flex min-w-0 items-center gap-3">
								<ItemThumb
									className="size-10"
									color={artColor(item)}
									image={item.image}
									name={item.name}
									preview={staffRowPreview(item)}
									quality={item.quality}
								/>
								<div className="min-w-0">
									<Link
										className="flex items-center gap-1.5 font-medium outline-none hover:underline focus-visible:underline"
										href={itemHref(item.id)}
										onClick={(e) => e.stopPropagation()}
										prefetch={false}
									>
										<span className="truncate">{item.name}</span>
										{item.featured ? (
											<StarIcon
												aria-label="Featured"
												className="size-3.5 shrink-0 fill-current text-brand-text"
											/>
										) : null}
									</Link>
									{/* The phone's second line: what the hidden columns say. */}
									<div className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs md:hidden">
										<QualityTag quality={item.quality} />
										<span>{item.type}</span>
										<ItemPrice
											className="sm:hidden"
											fn={item.function}
											price={item.price}
											sale={item.sale}
											salePrice={item.salePrice}
										/>
									</div>
								</div>
							</div>
						</TableCell>
						<TableCell className="hidden text-muted-foreground md:table-cell">
							{item.type}
						</TableCell>
						<TableCell className="hidden md:table-cell">
							<QualityTag quality={item.quality} />
						</TableCell>
						<TableCell className="hidden text-right sm:table-cell">
							<ItemPrice
								fn={item.function}
								price={item.price}
								sale={item.sale}
								salePrice={item.salePrice}
							/>
						</TableCell>
						<TableCell className="hidden text-right tabular-nums lg:table-cell">
							<Num value={item.owned} />
						</TableCell>
						<TableCell className="hidden text-right tabular-nums lg:table-cell">
							<Num value={item.listed} />
						</TableCell>
						<TableCell className="hidden text-right tabular-nums lg:table-cell">
							<Num value={item.sold} />
						</TableCell>
						<TableCell>
							<ItemStatePill item={item} />
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}
