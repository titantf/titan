"use client";

// The Chat Bubble quick slots of a loadout preset as one numbered list
// (Designer, 1 Dec 2026): the number is the key a player presses after !cb in
// game, or the slot of `sm_cb <n>` in a bind. Each row shows the phrase
// itself, then Change and Remove; the up and down buttons swap two slots.
// The server checks every equip (ownership, type, the phrase).
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { BubbleArt } from "@/components/items/bubble-art";
import { effectItemOf } from "@/components/items/effect-art";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";
import type { InventoryRow, LoadoutSlotView } from "./types";

const CATEGORY = "Chat Bubble";

const phraseOf = (slot: LoadoutSlotView): string | null => {
	if (!slot.item) {
		return null;
	}
	const effect = effectItemOf({ fn: slot.item.function, type: slot.item.type });
	return effect?.text || plainText(slot.item.name);
};

export function ChatBubbleLoadout({
	preset,
	slots,
	onPick,
}: {
	preset: number;
	/** The eight Chat Bubble slots of the preset, key 1 first. */
	slots: LoadoutSlotView[];
	onPick: (slot: LoadoutSlotView) => void;
}) {
	const invalidate = useInvalidateInventory();
	// Owned copies: a swap equips by inventory id.
	const owned = useQuery({
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>("/api/inventory/loadout/options", {
				category: CATEGORY,
			}),
		queryKey: [...INVENTORY_KEY, "loadout-options", CATEGORY],
	});
	const path = (slot: LoadoutSlotView) =>
		`/api/inventory/loadout/${preset}/${slot.slot}`;
	/** Put what `source` holds (a bubble, Random, or nothing) into `slot`. */
	const copyInto = (slot: LoadoutSlotView, source: LoadoutSlotView) => {
		if (source.random) {
			return api.put(path(slot), { random: true });
		}
		const { item } = source;
		const row = item
			? owned.data?.items.find((r) => r.itemId === item.itemId)
			: null;
		return row
			? api.put(path(slot), { inventoryId: row.id })
			: api.delete(path(slot));
	};
	const starters = useQuery({
		queryFn: () =>
			api.get<{ claimed: boolean }>("/api/inventory/chat-bubbles/starters"),
		queryKey: [...INVENTORY_KEY, "chat-bubble-starters"],
	});
	const claim = useMutation({
		mutationFn: () =>
			api.post<{ granted: string[] }>("/api/inventory/chat-bubbles/starters"),
		onError: toastError,
		onSuccess: async ({ granted }) => {
			toast.success(`Free chat bubbles added: ${granted.join(", ")}`);
			await invalidate();
		},
	});

	const change = useMutation({
		mutationFn: async (
			op: { remove: LoadoutSlotView } | { from: number; to: number }
		) => {
			if ("remove" in op) {
				await api.delete(path(op.remove));
				return;
			}
			const a = slots[op.from];
			const b = slots[op.to];
			if (!(a && b)) {
				return;
			}
			await copyInto(b, a);
			await copyInto(a, b);
		},
		onError: toastError,
		onSettled: () => invalidate(),
	});
	const busy = change.isPending || owned.isPending;

	return (
		<div className="space-y-2">
			<p className="text-muted-foreground text-sm">
				In game: type <span className="text-foreground font-semibold">!cb</span>
				, then the number.
			</p>
			{starters.data && !starters.data.claimed ? (
				<div className="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3">
					<span className="text-sm">
						Every player gets a few chat bubbles for free.
					</span>
					<Button
						disabled={claim.isPending}
						onClick={() => claim.mutate()}
						size="sm"
					>
						Get free bubbles
					</Button>
				</div>
			) : null}
			<ol className="space-y-1.5">
				{slots.map((slot, i) => {
					const phrase = phraseOf(slot);
					const key = i + 1;
					return (
						<li
							className="bg-muted/50 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl py-2 pr-2 pl-3"
							key={slot.slot}
						>
							<span className="w-6 shrink-0 text-center text-xl font-extrabold tabular-nums">
								{key}
							</span>
							<div className="min-w-[8rem] flex-1">
								{phrase ? (
									<div className="h-14 w-28">
										<BubbleArt phrase={phrase} />
									</div>
								) : (
									<span className="text-muted-foreground text-sm">
										{slot.random ? "Random favourite" : "Empty"}
									</span>
								)}
							</div>
							<div className="ml-auto flex shrink-0 items-center gap-1">
								{phrase ? (
									<>
										<Button
											aria-label={`Move slot ${key} up`}
											disabled={busy || i === 0}
											onClick={() => change.mutate({ from: i, to: i - 1 })}
											size="icon-sm"
											variant="ghost"
										>
											<ArrowUpIcon />
										</Button>
										<Button
											aria-label={`Move slot ${key} down`}
											disabled={busy || i === slots.length - 1}
											onClick={() => change.mutate({ from: i, to: i + 1 })}
											size="icon-sm"
											variant="ghost"
										>
											<ArrowDownIcon />
										</Button>
										<Button
											disabled={busy}
											onClick={() => onPick(slot)}
											size="sm"
											variant="secondary"
										>
											Change
										</Button>
										<Button
											disabled={busy}
											onClick={() => change.mutate({ remove: slot })}
											size="sm"
											variant="ghost"
										>
											Remove
										</Button>
									</>
								) : (
									<Button
										disabled={busy}
										onClick={() => onPick(slot)}
										size="sm"
										variant="secondary"
									>
										Pick a bubble
									</Button>
								)}
							</div>
						</li>
					);
				})}
			</ol>
		</div>
	);
}
