"use client";

// The Chat Bubble quick slots of a loadout preset as one numbered list
// (Designer, 1 Dec 2026): the number is the key a player presses after !cb in
// game, or the slot of `sm_cb <n>` in a bind. Each row shows the phrase
// itself, then Change and Remove; the up and down buttons swap two slots.
// Every change shows at once and is saved after (`useSaveSlots`). The server
// checks every equip (ownership, type, the phrase).
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { BubbleArt } from "@/components/items/bubble-art";
import { effectItemOf } from "@/components/items/effect-art";
import { api } from "@/lib/api-client";

import { INVENTORY_KEY } from "./hooks";
import type { SlotChange } from "./loadout-changes";
import type { InventoryRow, LoadoutSlotView } from "./types";
import { useSaveSlots } from "./use-loadout";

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
	// Owned copies: a swap equips by inventory id.
	const owned = useQuery({
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>("/api/inventory/loadout/options", {
				category: CATEGORY,
			}),
		queryKey: [...INVENTORY_KEY, "loadout-options", CATEGORY],
	});
	const save = useSaveSlots();
	const send = (...changes: SlotChange[]) => save.mutate({ changes, preset });
	/** Put what `source` holds (a bubble, Random, or nothing) into `slot`. */
	const copyInto = (
		slot: LoadoutSlotView,
		source: LoadoutSlotView
	): SlotChange => {
		if (source.random) {
			return { body: { random: true }, poolSize: source.poolSize, slot };
		}
		const { item } = source;
		const row = item
			? owned.data?.items.find((r) => r.itemId === item.itemId)
			: null;
		return item && row
			? { body: { inventoryId: row.id }, item, itemId: item.itemId, slot }
			: { body: null, slot };
	};
	const swap = (a: LoadoutSlotView, b: LoadoutSlotView | undefined) => {
		if (b) {
			send(copyInto(b, a), copyInto(a, b));
		}
	};

	return (
		<div className="space-y-2">
			<p className="text-muted-foreground text-sm">
				In game: type <span className="font-semibold text-foreground">!cb</span>
				, then the number.
			</p>
			<ol className="space-y-1.5">
				{slots.map((slot, i) => {
					const phrase = phraseOf(slot);
					const key = i + 1;
					return (
						<li
							className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-muted/50 py-2 pr-2 pl-3"
							key={slot.slot}
						>
							<span className="w-6 shrink-0 text-center font-extrabold text-xl tabular-nums">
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
											disabled={!owned.data || i === 0}
											onClick={() => swap(slot, slots[i - 1])}
											size="icon-sm"
											variant="ghost"
										>
											<ArrowUpIcon />
										</Button>
										<Button
											aria-label={`Move slot ${key} down`}
											disabled={!owned.data || i === slots.length - 1}
											onClick={() => swap(slot, slots[i + 1])}
											size="icon-sm"
											variant="ghost"
										>
											<ArrowDownIcon />
										</Button>
										<Button
											onClick={() => onPick(slot)}
											size="sm"
											variant="secondary"
										>
											Change
										</Button>
										<Button
											onClick={() => send({ body: null, slot })}
											size="sm"
											variant="ghost"
										>
											Remove
										</Button>
									</>
								) : (
									<Button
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
