"use client";

// Gift Wrap (#1351) in the inspect view of one of your items: wrap a
// tradable item into a present with a Gift Wrap from the shop. The window then
// shows the present (./present-body.tsx). The Gift Wrap's own window picks the
// item first (#2060). The server decides what may be wrapped
// (apps/server/src/services/inventory/gift-wrap.ts).
import {
	GIFT_WRAP_FUNCTION,
	type GiftWrapState,
	type WrappableItem,
	type WrappableList,
} from "@hype/contracts/gift-wrap";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { GiftIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { HoldButton } from "@/components/core/micro/hold-button";
import { ItemTile } from "@/components/items/item-tile";
import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { QueryError } from "@/components/site/query-state";
import { ToolCard } from "@/components/tool-items/tool-cards";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { INVENTORY_KEY } from "./hooks";
import { ItemFullName } from "./item-full-name";
import type { InventoryRow } from "./types";
import { useCopyReads } from "./use-inspect";
import { type PresentControls, usePresent } from "./use-present";

/** Wrap an item you own, or pick the item a Gift Wrap is used on. */
export function GiftWrapPanel({
	item,
	onDone,
	present,
}: {
	item: InventoryRow;
	/** Closes the window. */
	onDone: () => void;
	present: PresentControls;
}) {
	return item.function === GIFT_WRAP_FUNCTION ? (
		<GiftWrapUse onDone={onDone} />
	) : (
		<WrapAction id={item.id} present={present} />
	);
}

function useWrapState(id: string) {
	const reads = useCopyReads(id);
	return useQuery({
		enabled: reads,
		queryFn: () => api.get<GiftWrapState>(`/api/inventory/items/${id}/wrap`),
		queryKey: [...INVENTORY_KEY, "item", id, "wrap"],
	});
}

function WrapAction({ id, present }: { id: string; present: PresentControls }) {
	const { data } = useWrapState(id);
	// Without a Gift Wrap there is nothing to do here (the shop sells them).
	if (!data || data.wraps === 0) {
		return null;
	}
	return (
		<WrapOffer onWrap={present.wrap} state={data} wrapping={present.wrapping} />
	);
}

/** Hold to wrap, with what it uses up; or why this item cannot be wrapped. */
export function WrapOffer({
	onWrap,
	state,
	wrapping,
}: {
	onWrap: () => void;
	state: GiftWrapState;
	wrapping: boolean;
}) {
	const t = useT();
	if (state.blocked) {
		return (
			<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
				<GiftIcon className="size-3.5" />
				Gift Wrap: {state.blocked}
			</p>
		);
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<HoldButton
				disabled={wrapping}
				onConfirm={onWrap}
				size="sm"
				variant="outline"
			>
				<GiftIcon />
				{t("Hold to wrap as a present")}
			</HoldButton>
			<span className="text-muted-foreground text-xs">
				{state.wraps === 1
					? t(
							"Uses 1 of your {count} Gift Wrap. It stays in your inventory as a present until you send it.",
							{ count: state.wraps }
						)
					: t(
							"Uses 1 of your {count} Gift Wraps. It stays in your inventory as a present until you send it.",
							{ count: state.wraps }
						)}
				{state.takesOff
					? ` ${t("You are wearing it, so it is taken off.")}`
					: null}
			</span>
		</div>
	);
}

/** The picked item, named above the button that wraps it. */
function PickedItem({
	item,
	onWrap,
	wrapping,
}: {
	item: WrappableItem;
	onWrap: () => void;
	wrapping: boolean;
}) {
	const t = useT();
	const { data, error, refetch } = useWrapState(item.id);
	return (
		<div className="space-y-3 rounded-lg bg-tint p-3">
			<div className="flex items-center gap-3">
				<ItemTile item={item} size="sm" />
				<p className="min-w-0 flex-1 break-words font-semibold text-sm">
					<ItemFullName item={item} />
				</p>
			</div>
			{data ? (
				<PickedOffer onWrap={onWrap} state={data} wrapping={wrapping} />
			) : null}
			{error && !data ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title={t("Couldn't check this item")}
				/>
			) : null}
			{data || error ? null : <Skeleton className="h-8 w-full" />}
		</div>
	);
}

/** Like `WrapOffer`; the last Gift Wrap may be gone since the window opened. */
function PickedOffer(props: Parameters<typeof WrapOffer>[0]) {
	const t = useT();
	return props.state.wraps === 0 ? (
		<p className="text-muted-foreground text-xs">
			{t("You have no Gift Wraps left.")}
		</p>
	) : (
		<WrapOffer {...props} />
	);
}

/**
 * A Gift Wrap used from its own window (#2060): choose the item, then hold to
 * wrap it. The window closes after it, for the Gift Wrap in it may be used up.
 */
function GiftWrapUse({ onDone }: { onDone: () => void }) {
	const t = useT();
	const [picking, setPicking] = useState(false);
	const [target, setTarget] = useState<WrappableItem | null>(null);
	const router = useRouter();
	const { phase, wrap, wrapping } = usePresent(target?.id ?? "");
	const items = useQuery({
		enabled: picking,
		queryFn: () => api.get<WrappableList>("/api/inventory/wrappable"),
		queryKey: [...INVENTORY_KEY, "wrappable"],
	});
	const wrapTarget = () =>
		wrap(({ itemId, message }) => {
			toast.success(message, {
				action: {
					label: t("Open present"),
					onClick: () =>
						router.push(`/inventory/me?inspect=${itemId}` as Route),
				},
			});
			onDone();
		});
	return (
		<div className="space-y-3">
			<ToolCard
				busy={wrapping}
				icon={<GiftIcon aria-hidden className="size-5 shrink-0" />}
				name={t("Wraps one item")}
				onUse={() => setPicking(true)}
				text={t("The item becomes a present that you can send or trade.")}
				use={target ? t("Choose another item") : t("Choose an item to wrap")}
			>
				<ItemPickerDialog
					defaultSort="newest"
					description={t(
						"Pick one item. Nothing is used up until you hold to wrap it."
					)}
					empty={
						<p className="text-muted-foreground text-sm">
							{t("You have no items that can be wrapped.")}
						</p>
					}
					error={items.error}
					footer={t(
						"Favourited, equipped and untradable items cannot be wrapped."
					)}
					items={items.data?.items}
					loading={items.isPending}
					onOpenChange={setPicking}
					onRetry={() => items.refetch()}
					onToggle={(item) => {
						setTarget(item);
						setPicking(false);
					}}
					open={picking}
					picked={target ? [target.id] : []}
					remember="gift-wrap"
					single
					title={t("Choose an item to wrap")}
				/>
			</ToolCard>
			{target ? (
				<PickedItem
					item={target}
					key={target.id}
					onWrap={wrapTarget}
					wrapping={wrapping || phase === "wrapped"}
				/>
			) : null}
		</div>
	);
}
