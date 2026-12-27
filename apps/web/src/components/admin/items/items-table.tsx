"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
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
import { ItemTile } from "@/components/items/item-tile";

import { ItemPrice, ItemStatePill } from "./item-bits";

export const itemHref = (id: string) => `/admin/items/${id}` as Route;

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
		<div className="@container">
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
						<TableHead className="hidden @2xl:table-cell">Type</TableHead>
						<TableHead className="hidden @2xl:table-cell">Quality</TableHead>
						<TableHead className="hidden text-right @lg:table-cell">
							Price
						</TableHead>
						<TableHead className="hidden text-right @4xl:table-cell">
							Owned
						</TableHead>
						<TableHead className="hidden text-right @4xl:table-cell">
							Listed
						</TableHead>
						<TableHead className="hidden text-right @4xl:table-cell">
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
							<TableCell className="whitespace-normal">
								<div className="flex min-w-0 items-center gap-3">
									<ItemTile className="cursor-pointer" item={item} size={40} />
									<div className="min-w-0">
										<Link
											className="flex items-center gap-1.5 font-medium outline-none hover:underline focus-visible:underline"
											href={itemHref(item.id)}
											onClick={(e) => e.stopPropagation()}
											prefetch={false}
										>
											<span className="min-w-0 break-words">{item.name}</span>
											{item.featured ? (
												<StarIcon
													aria-label="Featured"
													className="size-3.5 shrink-0 fill-current text-brand-text"
												/>
											) : null}
										</Link>
										{/* The second line: what the hidden columns say. */}
										<div className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs @4xl:hidden">
											<QualityTag
												className="@2xl:hidden"
												quality={item.quality}
											/>
											<span className="@2xl:hidden">
												{itemTypeName(item.type)}
											</span>
											<ItemPrice className="@lg:hidden" item={item} />
											<span className="tabular-nums">
												<Num value={item.owned} /> owned,{" "}
												<Num value={item.listed} /> listed,{" "}
												<Num value={item.sold} /> sold
											</span>
										</div>
									</div>
								</div>
							</TableCell>
							<TableCell className="hidden text-muted-foreground @2xl:table-cell">
								{itemTypeName(item.type)}
							</TableCell>
							<TableCell className="hidden @2xl:table-cell">
								<QualityTag quality={item.quality} />
							</TableCell>
							<TableCell className="hidden text-right @lg:table-cell">
								<ItemPrice item={item} />
							</TableCell>
							<TableCell className="hidden text-right tabular-nums @4xl:table-cell">
								<Num value={item.owned} />
							</TableCell>
							<TableCell className="hidden text-right tabular-nums @4xl:table-cell">
								<Num value={item.listed} />
							</TableCell>
							<TableCell className="hidden text-right tabular-nums @4xl:table-cell">
								<Num value={item.sold} />
							</TableCell>
							<TableCell>
								<ItemStatePill item={item} />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
