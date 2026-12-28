"use client";

import type { CatalogMine } from "@hype/contracts/item-catalog-schemas";
import {
	type QueryClient,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useBrandReveal } from "@/components/items/brand-cards/brand-card-reveal";
import { isToolItem } from "@/components/tool-items/tool-panels";
import { useFlags } from "@/hooks/use-flags";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { useHoldWindows } from "@/lib/hold-windows";
import { toast } from "@/lib/toast";
import {
	toastError,
	useInvalidateInventory,
	useInvalidateWithout,
} from "./hooks";
import { runHeldAction } from "./item-action";
import { type ItemWish, takeWish, wishEnded } from "./item-now";
import { redeemReveal } from "./redeem-reveal";
import type { InspectResult, InventoryRow } from "./types";
import { inspectKey } from "./use-inspect";
import { useKindOpening } from "./use-kind-opening";
import { minePath } from "./use-mine";

const InspectDialog = dynamic(
	() => import("./inspect-dialog").then((m) => m.InspectDialog),
	{ ssr: false }
);

/** What became of a wish: a chest to open, a used item, or only its window. */
type Outcome =
	| { chest: InventoryRow }
	| { message: string; used: InventoryRow }
	| { windowOf: string };

/** What one press does with the copy; null: its window asks for more. */
function pressOf({ actions, item }: InspectResult, minor: boolean) {
	const primary = actions?.primary;
	if (primary === "open") {
		return minor ? null : primary;
	}
	// A tool asks what to use it on, and a use that can fail says so first.
	const asks = isToolItem(item) || Boolean(item.failChance);
	return !asks && (primary === "use" || primary === "open-fragment")
		? primary
		: null;
}

async function carryOut(
	{ copyId, itemId, want }: ItemWish,
	client: QueryClient,
	minor: boolean,
	t: Translate
): Promise<Outcome> {
	const id =
		copyId ??
		(await api.get<CatalogMine>(minePath(itemId ?? ""))).copy?.id ??
		null;
	if (id === null) {
		throw new Error(t("You don't have this item to use any more."));
	}
	if (want === "window") {
		return { windowOf: id };
	}
	const found = await client.fetchQuery({
		queryFn: () => api.get<InspectResult>(`/api/inventory/items/${id}`),
		queryKey: inspectKey(id),
	});
	const press = pressOf(found, minor);
	if (press === null) {
		return { windowOf: id };
	}
	if (press === "open") {
		return { chest: found.item };
	}
	const { message } = await runHeldAction(client, press, found.item, t);
	return { message, used: found.item };
}

/** Does what `itemNow` asked: opens, uses, or shows the item's window. */
export function ItemNowLayer({ wish }: { wish: ItemWish | null }) {
	const t = useT();
	const client = useQueryClient();
	const invalidate = useInvalidateInventory();
	const itemsGone = useInvalidateWithout();
	const { minor } = useFlags();
	const brand = useBrandReveal();
	const [shownId, setShownId] = useState<string | null>(null);
	const mounted = useOpenedOnce(shownId !== null);
	// The window for new items waits until this one is closed.
	useHoldWindows(shownId !== null);
	const after = useRef<ItemWish["onDone"]>(undefined);
	const done = () => {
		after.current?.();
		after.current = undefined;
	};
	const chests = useKindOpening(done);

	const { isPending, mutate } = useMutation({
		mutationFn: (asked: ItemWish) => {
			after.current = asked.onDone;
			return carryOut(asked, client, minor, t);
		},
		onError: (error) => {
			toastError(error);
			// What the page showed is out of date.
			invalidate();
		},
		onSuccess: (outcome, { count = 1 }) => {
			if ("windowOf" in outcome) {
				setShownId(outcome.windowOf);
				return;
			}
			if ("chest" in outcome) {
				chests.open(outcome.chest, count);
				return;
			}
			const reveal = redeemReveal(outcome.used, outcome.message);
			if (reveal) {
				brand.reveal(reveal);
			} else {
				toast.success(outcome.message);
			}
			itemsGone(outcome.used.id);
			done();
		},
	});

	useEffect(() => {
		if (wish && takeWish(wish)) {
			mutate(wish);
		}
	}, [mutate, wish]);

	const working = isPending || chests.busy;
	const worked = useRef(false);
	useEffect(() => {
		if (worked.current && !working) {
			wishEnded();
		}
		worked.current = working;
	}, [working]);

	return (
		<>
			{brand.layer}
			{chests.layer}
			{mounted ? (
				<InspectDialog
					id={shownId}
					onOpenChange={(open) => {
						if (!open) {
							setShownId(null);
							done();
						}
					}}
				/>
			) : null}
		</>
	);
}
