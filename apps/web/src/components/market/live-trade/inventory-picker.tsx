"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { ItemImage, ItemTooltip } from "@/components/market/item-tile";
import { countLabel } from "@/lib/format";
import { ITEM_QUALITIES } from "@/lib/items";

import { AmountForm } from "./amount-form";
import { valueText } from "./table-items";
import type { TradeState, ViewerAction } from "./trade-machine";
import { LIVE_TRADE_MAX_ITEMS } from "./trade-machine";
import type { LiveTradeSession, TradeItem } from "./types";

function PickerTile({
	disabled,
	entry,
	on,
	onToggle,
}: {
	disabled: boolean;
	entry: TradeItem;
	on: boolean;
	onToggle: () => void;
}) {
	const name = `${entry.item.quality} ${plainText(entry.item.name)}`;
	const locked = !entry.tradable;
	return (
		<li>
			<ItemTooltip
				extra={
					<p className="text-xs opacity-80">
						{locked ? entry.lockReason : valueText(entry)}
					</p>
				}
				item={entry.item}
				trigger={
					<button
						aria-disabled={locked || disabled || undefined}
						aria-label={
							locked
								? `${name}. ${entry.lockReason ?? "Can't be traded."}`
								: name
						}
						aria-pressed={locked ? undefined : on}
						className="group relative block w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
						onClick={locked || disabled ? undefined : onToggle}
						type="button"
					/>
				}
			>
				<ItemImage
					className={cn("w-full", (on || locked) && "opacity-40")}
					item={entry.item}
				/>
				{on ? (
					<span className="trade-team-fill absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full">
						<CheckIcon
							aria-hidden="true"
							className="size-3"
							strokeWidth={3.5}
						/>
					</span>
				) : null}
				{locked ? (
					<span className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-foreground text-background">
						<LockIcon aria-hidden="true" className="size-2.5" />
					</span>
				) : null}
			</ItemTooltip>
		</li>
	);
}

/**
 * The viewer's inventory under the table: search, a quality filter, and a
 * tap to put an item down or take it back. Items on the table stay in the
 * grid, ticked, so the grid does not jump. Credits and gems sit below.
 */
export function InventoryPicker({
	canEdit,
	onAction,
	session,
	trade,
}: {
	canEdit: boolean;
	onAction: (action: ViewerAction) => void;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const [search, setSearch] = useState("");
	const [quality, setQuality] = useState("");
	const mine = trade.sides[session.you];
	const qualities = useMemo(() => {
		const present = new Set(session.inventory.map((e) => e.item.quality));
		return ITEM_QUALITIES.filter((q) => present.has(q));
	}, [session.inventory]);
	const shown = useMemo(() => {
		const q = search.trim().toUpperCase();
		return session.inventory.filter(
			(e) =>
				(!quality || e.item.quality === quality) &&
				`${e.item.quality} ${plainText(e.item.name)} ${e.item.type}`
					.toUpperCase()
					.includes(q)
		);
	}, [session.inventory, search, quality]);
	const full = mine.items.length >= LIVE_TRADE_MAX_ITEMS;

	return (
		<section
			aria-labelledby="trade-inventory-title"
			className="overflow-hidden rounded-2xl border bg-card"
			data-team={session.you}
		>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-3 py-2 sm:px-4">
				<div className="flex min-w-0 items-baseline gap-2">
					<h2 className="font-semibold text-sm" id="trade-inventory-title">
						Your inventory
					</h2>
					<span className="truncate text-muted-foreground text-xs">
						{mine.items.length} of {LIVE_TRADE_MAX_ITEMS} on the table
					</span>
				</div>
				<div className="flex w-full gap-2 sm:w-auto">
					<div className="relative min-w-0 flex-1 sm:w-44">
						<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input
							aria-label="Search your inventory"
							className="pl-8"
							onChange={(e) => setSearch(e.target.value)}
							placeholder="Search"
							value={search}
						/>
					</div>
					<NativeSelect
						aria-label="Quality"
						className="w-36"
						onChange={(e) => setQuality(e.target.value)}
						value={quality}
					>
						<option value="">All qualities</option>
						{qualities.map((q) => (
							<option key={q} value={q}>
								{q}
							</option>
						))}
					</NativeSelect>
				</div>
			</div>
			{full ? (
				<p className="border-b px-3 py-1.5 text-muted-foreground text-xs sm:px-4">
					Your side is full. Take an item off to add another.
				</p>
			) : null}
			{shown.length === 0 ? (
				<p className="px-4 py-10 text-center text-muted-foreground text-sm">
					{session.inventory.length === 0
						? "Your inventory is empty. You can still offer credits or gems."
						: `No items match. ${countLabel(session.inventory.length, "item")} in your inventory.`}
				</p>
			) : (
				<ul className="grid grid-cols-5 gap-2 p-3 sm:grid-cols-8 sm:p-4 md:max-h-64 md:overflow-y-auto lg:grid-cols-10">
					{shown.map((entry) => {
						const on = mine.items.includes(entry.inventoryItemId);
						return (
							<PickerTile
								disabled={!canEdit || (full && !on)}
								entry={entry}
								key={entry.inventoryItemId}
								on={on}
								onToggle={() =>
									onAction({
										itemId: entry.inventoryItemId,
										type: on ? "remove_item" : "add_item",
									})
								}
							/>
						);
					})}
				</ul>
			)}
			<AmountForm
				balance={session.balance}
				canEdit={canEdit}
				credits={mine.credits}
				gems={mine.gems}
				onAction={onAction}
			/>
		</section>
	);
}
