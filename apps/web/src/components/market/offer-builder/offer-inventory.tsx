"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { type ReactNode, useMemo, useState } from "react";

import { useT } from "@/i18n/provider";
import { toast } from "@/lib/toast";

import { entryPickerItem, PagePicker, shopPrice } from "../market-picker";
import type { InventoryEntry, MarketUser } from "../types";
import {
	autoAddEntries,
	autoAddError,
	availableEntries,
	roomFor,
	type Side,
	sideCount,
	sideFull,
} from "./offer-draft";

/** The inventory query of the open tab. */
interface InventorySource {
	data?: { items: InventoryEntry[] };
	error: Error | null;
	isPending: boolean;
	refetch: () => unknown;
}

const NONE: string[] = [];

/**
 * Both inventories as tabs, each in the site's item picker: the side's
 * currency inputs (`children`) on top, then the items. A tap adds an item
 * to the open tab's side or takes it off again (offered items stay ticked).
 * "Auto add" puts the first N items that match the search on the side, but
 * never a favourite of yours.
 */
export function OfferInventory({
	children,
	onAdd,
	onRemove,
	onTab,
	partner,
	selected,
	source,
	tab,
}: {
	children: ReactNode;
	onAdd: (ids: string[]) => void;
	onRemove: (id: string) => void;
	onTab: (tab: Side) => void;
	partner: MarketUser;
	/** Items the open tab's side already offers. */
	selected: string[];
	source: InventorySource;
	tab: Side;
}) {
	const t = useT();
	// The picker sends its search here, so "Auto add" takes the same matches.
	const [search, setSearch] = useState("");
	const [autoCount, setAutoCount] = useState("");
	const entries = source.data?.items;
	const items = useMemo(
		() =>
			entries &&
			availableEntries(entries, NONE, search).map((e) =>
				entryPickerItem(e, e.refusals?.trade ?? null)
			),
		[entries, search]
	);
	const full = roomFor(selected.length) === 0;
	const owner =
		tab === "mine"
			? t("Your inventory")
			: t("{name}'s inventory", { name: partner.name });
	const nothing =
		tab === "mine"
			? t("Your inventory is empty.")
			: t("{name} has no items to trade.", { name: partner.name });
	// The search runs here, so a search with no match also lands on `empty`.
	const emptyText = search ? t("No item matches this search.") : nothing;

	const toggle = (id: string) => {
		if (selected.includes(id)) {
			onRemove(id);
		} else if (!full) {
			onAdd([id]);
		}
	};

	const autoAdd = () => {
		const available = autoAddEntries(entries ?? [], selected, search, tab);
		const error = autoAddError(autoCount, available.length, selected.length, t);
		if (error) {
			toast.error(error);
			return;
		}
		const n = Number(autoCount);
		toast.success(
			n === 1
				? t("Adding {count} item…", { count: n })
				: t("Adding {count} items…", { count: n })
		);
		onAdd(available.slice(0, n).map((e) => e.inventoryItemId));
		setAutoCount("");
	};

	return (
		<section className="rounded-lg bg-tint">
			<div className="border-b p-2">
				<Tabs onValueChange={(v) => onTab(v as Side)} value={tab}>
					<TabsList>
						<TabsTrigger value="mine">{t("Your inventory")}</TabsTrigger>
						<TabsTrigger value="theirs">
							{t("{name}'s inventory", { name: partner.name })}
						</TabsTrigger>
					</TabsList>
				</Tabs>
			</div>
			{children}
			<div className="p-2">
				<PagePicker
					className="h-[32rem]"
					empty={<p className="text-muted-foreground text-sm">{emptyText}</p>}
					error={source.error}
					footer={sideCount(selected.length, t)}
					items={items}
					loading={source.isPending}
					meta={shopPrice}
					onRetry={() => source.refetch()}
					onSearch={setSearch}
					onToggle={(item) => toggle(item.id)}
					openLabel={
						tab === "mine" ? t("Add your items") : t("Add their items")
					}
					picked={selected}
					title={owner}
					toolbar={
						<div className="flex flex-col gap-1">
							<div className="flex items-center gap-2">
								<Input
									aria-label={t("How many items to auto add")}
									className="h-8 w-24"
									inputMode="numeric"
									onChange={(e) => setAutoCount(e.target.value)}
									placeholder={t("How many")}
									value={autoCount}
								/>
								<Button onClick={autoAdd} size="sm" variant="outline">
									{t("Auto add")}
								</Button>
							</div>
							{full ? (
								<p className="text-muted-foreground text-xs" role="status">
									{sideFull(t)}
								</p>
							) : null}
						</div>
					}
				/>
			</div>
		</section>
	);
}
