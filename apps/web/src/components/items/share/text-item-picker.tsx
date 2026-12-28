"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type {
	CatalogPage,
	CatalogRow,
} from "@hype/contracts/item-catalog-schemas";

import { api } from "@/lib/api-client";
import type { TextItemPickerProps } from "@/lib/item-slots";

import { CatalogPickerDialog } from "../picker/catalog-pick";
import type { PickerItem } from "../picker/item-picker";

const NONE: readonly string[] = [];

const searchCatalog = async (search: string): Promise<readonly CatalogRow[]> =>
	(
		await api.get<CatalogPage>("/api/items/catalog", {
			order: "name",
			pets: "yes",
			search,
		})
	).items;

const toItem = (item: CatalogRow): PickerItem => ({
	function: item.effect,
	id: item.id,
	image: item.image,
	itemId: item.id,
	name: plainText(item.name),
	quality: item.quality,
	type: item.type,
	valueCents: item.currency === "credits" && item.price > 0 ? item.price : null,
});

/** The site's item picker over the item catalog, for the text boxes (#1429). */
export function TextItemPicker({
	onOpenChange,
	onPick,
	open,
}: TextItemPickerProps) {
	return (
		<CatalogPickerDialog
			description="The item shows as a card in your text."
			minSearch={2}
			onOpenChange={onOpenChange}
			onToggle={(item) =>
				onPick({
					name: plainText(item.name),
					target: { place: "catalog", ref: item.id },
				})
			}
			open={open}
			picked={NONE}
			queryKey={(q) => ["items", "catalog", "pick", q]}
			search={searchCatalog}
			title="Add an item"
			toItem={toItem}
		/>
	);
}
