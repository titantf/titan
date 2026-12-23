"use client";

// Gift Wrap (#1351) in the inspect view of one of your items: wrap a
// tradable item into a present with a Gift Wrap from the shop, and unwrap a
// present you hold. The server decides what may be wrapped
// (apps/server/src/services/inventory/gift-wrap.ts).
import {
	GIFT_WRAP_FUNCTION,
	type GiftWrapResult,
	type GiftWrapState,
	type ItemWrapView,
	presentFrom,
} from "@hype/contracts/gift-wrap";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeftRightIcon, GiftIcon, PackageOpenIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { HoldButton } from "@/components/core/micro/hold-button";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";
import type { InventoryRow } from "./types";

/* The offer builder is a chunk of its own, loaded on first open. */
const SendItemDialog = dynamic(
	() =>
		import("@/components/market/offer-builder/send-item-dialog").then(
			(m) => m.SendItemDialog
		),
	{ ssr: false }
);

function useGiftWrapAction(
	id: string,
	kind: "wrap" | "unwrap",
	onDone: () => void
) {
	const invalidate = useInvalidateInventory();
	return useMutation({
		mutationFn: () =>
			api.post<GiftWrapResult>(`/api/inventory/items/${id}/${kind}`),
		onError: toastError,
		onSuccess: async ({ message }) => {
			toast.success(message);
			await invalidate();
			onDone();
		},
	});
}

/** Wrap, unwrap or how to use a Gift Wrap, for an item you own. */
export function GiftWrapPanel({
	item,
	onDone,
}: {
	item: InventoryRow;
	onDone: () => void;
}) {
	if (item.wrap) {
		return <PresentActions id={item.id} onDone={onDone} wrap={item.wrap} />;
	}
	if (item.function === GIFT_WRAP_FUNCTION) {
		return (
			<p className="text-muted-foreground text-sm">
				To use it, open a tradable item in your inventory and choose Wrap as a
				present.
			</p>
		);
	}
	return <WrapAction id={item.id} onDone={onDone} />;
}

/** "Send in a trade": the offer opens here with the present on your side. */
function SendPresent({ id, onDone }: { id: string; onDone: () => void }) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	return (
		<>
			<Button onClick={() => setOpen(true)} size="sm" variant="outline">
				<ArrowLeftRightIcon />
				Send in a trade
			</Button>
			{mounted ? (
				<SendItemDialog
					inventoryItemId={id}
					onOpenChange={setOpen}
					onSent={() => {
						setOpen(false);
						onDone();
					}}
					open={open}
				/>
			) : null}
		</>
	);
}

function PresentActions({
	id,
	wrap,
	onDone,
}: {
	id: string;
	wrap: ItemWrapView;
	onDone: () => void;
}) {
	const unwrap = useGiftWrapAction(id, "unwrap", onDone);
	return (
		<div className="space-y-2 rounded-md bg-tint p-3 text-sm">
			<p className="flex items-center gap-1.5 font-medium">
				<GiftIcon className="size-4 text-brand-text" />
				{wrap.self ? "You wrapped this as a present" : presentFrom(wrap)}
			</p>
			<p className="text-muted-foreground">
				{wrap.self
					? "Send or trade it to someone: they unwrap it, and it shows that you gave it. Unwrapping it yourself keeps the item, but the Gift Wrap stays used."
					: "Unwrap it to see what is inside. It then shows who gave it to you."}
			</p>
			<div className="flex flex-wrap gap-2">
				{wrap.self ? (
					<>
						<SendPresent id={id} onDone={onDone} />
						<HoldButton
							disabled={unwrap.isPending}
							onConfirm={() => unwrap.mutate()}
							size="sm"
							variant="ghost"
						>
							Hold to unwrap
						</HoldButton>
					</>
				) : (
					<Button
						disabled={unwrap.isPending}
						onClick={() => unwrap.mutate()}
						size="sm"
					>
						<PackageOpenIcon />
						Unwrap
					</Button>
				)}
			</div>
		</div>
	);
}

function WrapAction({ id, onDone }: { id: string; onDone: () => void }) {
	const state = useQuery({
		queryFn: () => api.get<GiftWrapState>(`/api/inventory/items/${id}/wrap`),
		queryKey: [...INVENTORY_KEY, "item", id, "wrap"],
	});
	const wrap = useGiftWrapAction(id, "wrap", onDone);
	const { data } = state;
	// Without a Gift Wrap there is nothing to do here (the shop sells them).
	if (!data || data.wraps === 0) {
		return null;
	}
	if (data.blocked) {
		return (
			<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
				<GiftIcon className="size-3.5" />
				Gift Wrap: {data.blocked}
			</p>
		);
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<HoldButton
				disabled={wrap.isPending}
				onConfirm={() => wrap.mutate()}
				size="sm"
				variant="outline"
			>
				<GiftIcon />
				Hold to wrap as a present
			</HoldButton>
			<span className="text-muted-foreground text-xs">
				Uses 1 of your {data.wraps} Gift Wrap{data.wraps === 1 ? "" : "s"}.
			</span>
		</div>
	);
}
