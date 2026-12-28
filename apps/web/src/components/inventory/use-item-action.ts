"use client";

import { useQueryClient } from "@tanstack/react-query";

import { useT } from "@/i18n/provider";
import { type ActionKind, runHeldAction } from "./item-action";
import type { InventoryRow } from "./types";

/** What the buttons of the item window run for this copy. */
export function useItemAction(item: InventoryRow, sellPrice: number) {
	const client = useQueryClient();
	const t = useT();
	return (kind: ActionKind) => runHeldAction(client, kind, item, t, sellPrice);
}
