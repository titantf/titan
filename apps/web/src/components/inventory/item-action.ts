// What the buttons of the item window do on the server, and what they say after.
import { plainText } from "@hype/contracts/colour-codes";
import type { SellItemRequest } from "@hype/contracts/inventory-schemas";
import { qualityName } from "@hype/contracts/quality-name";
import { shinyName } from "@hype/contracts/shiny";
import { unusualName } from "@hype/contracts/unusual-effects";
import type { QueryClient } from "@tanstack/react-query";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { whileOpening } from "./refresh-inventory";
import type { FragmentOpenResult, InventoryRow } from "./types";

export type ActionKind = "sell" | "delete" | "use" | "open-fragment";

/**
 * Run an owner action and return the toast message. `expectedPayout`: what the
 * sell button said; the server never sells for less (#3885).
 */
export async function runAction(
	kind: ActionKind,
	item: InventoryRow,
	t: Translate,
	expectedPayout?: number
): Promise<{ message: string; credits?: boolean }> {
	const name = shinyName(
		item.shiny,
		unusualName(item.unusual, qualityName(item.quality, plainText(item.name)))
	);
	const base = `/api/inventory/items/${item.id}`;
	if (kind === "sell") {
		const { payout } = await api.post<{ payout: number }>(`${base}/sell`, {
			expectedPayout,
		} satisfies SellItemRequest);
		return {
			credits: true,
			message: t("{item} was successfully sold for {credits}.", {
				item: name,
				credits: formatCredits(payout, { unit: true }),
			}),
		};
	}
	if (kind === "delete") {
		await api.delete(base);
		return { message: t("{item} was deleted.", { item: name }) };
	}
	if (kind === "use") {
		const { message } = await api.post<{ message: string }>(`${base}/use`);
		return { message };
	}
	// The server names what the fragment gave in `message`.
	const { message } = await api.post<FragmentOpenResult>(
		"/api/inventory/fragments/open",
		{ id: item.id }
	);
	return { message };
}

/**
 * `runAction` with the copy left alone from the press on: each of these uses it
 * up, and "New item" can refresh the page before the answer is here, which read
 * a copy that was already gone (#2199). A refused action frees it again; after
 * one that worked, the caller names it to `useInvalidateWithout`.
 */
export const runHeldAction = (
	client: QueryClient,
	...[kind, item, t, expectedPayout]: Parameters<typeof runAction>
) =>
	whileOpening(
		client,
		[item.id],
		() => runAction(kind, item, t, expectedPayout),
		() => []
	);
