"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CopyIcon } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { LoadoutChoice, SlotChoice } from "./equip-target";
import {
	equipLabel,
	type InGameUse,
	inGameUse,
	loadoutName,
	suggestSlots,
} from "./equip-words";
import { copyToClipboard, toastError, useInvalidateInventory } from "./hooks";
import type { LoadoutSlotDef } from "./types";
import { useLoadout } from "./use-loadout";

/** How to use a chat bubble, emote or battle cry in game. */
export function InGameHint({ use }: { use: InGameUse }) {
	return (
		<div className="shrink-0 space-y-1.5 rounded-lg bg-muted/50 p-3 text-sm">
			<p>{use.text}</p>
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-muted-foreground">Or bind a key:</span>
				<code className="rounded bg-muted px-1.5 py-0.5 text-xs">
					{use.bind}
				</code>
				<Button
					aria-label="Copy the bind"
					onClick={() => copyToClipboard(use.bind, "Bind")}
					size="icon-sm"
					variant="ghost"
				>
					<CopyIcon />
				</Button>
			</div>
		</div>
	);
}

/**
 * equip_item.php: put an owned item into a loadout (#1498). It asks which
 * loadout, and which slot when the item fits more than one. The inventory's
 * inspect window shows it `framed`; the shop's Equip dialog has it as its
 * whole content, with the button pinned in the phone drawer.
 */
export function EquipPanel({
	copyId,
	framed = false,
	itemId,
	onDone,
	slots,
}: {
	/** The owned copy that is equipped (inventory item id). */
	copyId: string;
	framed?: boolean;
	itemId: string;
	onDone: () => void;
	slots: LoadoutSlotDef[];
}) {
	const invalidate = useInvalidateInventory();
	const loadout = useLoadout();
	const active = loadout.data?.activePreset ?? 0;
	const [pickedPreset, setPreset] = useState<number | null>(null);
	const [pickedSlots, setSlots] = useState<number[] | null>(null);
	const preset = pickedPreset ?? active;
	const views = loadout.data?.presets.find((p) => p.preset === preset)?.slots;
	const target = pickedSlots ?? suggestSlots(slots, views, itemId);
	const picked = slots.filter((s) => target.includes(s.slot));
	const already =
		picked.length > 0 &&
		picked.every(
			({ slot }) => views?.find((v) => v.slot === slot)?.item?.itemId === itemId
		);
	const use = inGameUse(slots, target[0]);
	const equip = useMutation({
		mutationFn: async () => {
			// Two slots go one after the other: they change the same loadout.
			for (const slot of target) {
				// biome-ignore lint/performance/noAwaitInLoops: one at a time on purpose.
				await api.put(`/api/inventory/loadout/${preset}/${slot}`, {
					inventoryId: copyId,
				});
			}
		},
		onError: toastError,
		onSuccess: async () => {
			toast.success(equipLabel({ already: true, picked, preset }), {
				description:
					preset === active ? undefined : `You use ${loadoutName(active)} now.`,
			});
			await invalidate();
			onDone();
		},
	});
	const body = (
		<>
			<LoadoutChoice active={active} onPick={setPreset} preset={preset} />
			<SlotChoice
				onPick={setSlots}
				picked={target}
				slots={slots}
				views={views}
			/>
			{use ? <InGameHint use={use} /> : null}
			<div
				className={cn(
					"shrink-0",
					!framed &&
						"max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-4 max-sm:bg-popover max-sm:px-4 max-sm:pt-2 max-sm:pb-4"
				)}
				data-drawer-footer={framed ? undefined : ""}
			>
				<Button
					className="h-10 w-full sm:h-9"
					disabled={
						loadout.isPending ||
						picked.length === 0 ||
						already ||
						equip.isPending
					}
					onClick={() => equip.mutate()}
				>
					{equipLabel({ already, picked, preset })}
				</Button>
			</div>
		</>
	);
	return framed ? (
		<div className="grid gap-4 rounded-lg bg-tint p-3">{body}</div>
	) : (
		body
	);
}
