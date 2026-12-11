"use client";

import { Button } from "@hype/ui/components/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { PRESETS } from "./constants";
import { toastError, useInvalidateInventory } from "./hooks";
import type { LoadoutSlotDef } from "./types";

export interface EquipOption {
	label: string;
	value: string;
}

/** Loadout presets as select options ("0" shows as "Loadout A"). */
export const presetOptions = (): EquipOption[] =>
	PRESETS.map((letter, i) => ({
		label: `Loadout ${letter}`,
		value: String(i),
	}));

/** Loadout slots as select options ("16" shows as "Trail"). */
export const slotOptions = (slots: LoadoutSlotDef[]): EquipOption[] =>
	slots.map((s) => ({ label: s.label, value: String(s.slot) }));

/**
 * The preset and slot pickers of the inspect dialog. Base UI's Select shows
 * the raw value in the trigger unless it gets `items`, so both selects pass
 * their labels: without them the player saw "0" and "16" and could not tell
 * which loadout or slot the item would go to.
 */
export function EquipTargetSelects({
	preset,
	slot,
	slots,
	onPreset,
	onSlot,
}: {
	preset: string;
	slot: string | null;
	slots: LoadoutSlotDef[];
	onPreset: (value: string) => void;
	onSlot: (value: string) => void;
}) {
	const presets = presetOptions();
	const slotItems = slotOptions(slots);
	return (
		<>
			<Select
				items={presets}
				onValueChange={(v) => onPreset(String(v))}
				value={preset}
			>
				<SelectTrigger aria-label="Loadout preset" className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{presets.map((o) => (
						<SelectItem key={o.value} value={o.value}>
							{o.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<Select
				items={slotItems}
				onValueChange={(v) => onSlot(String(v))}
				value={slot}
			>
				<SelectTrigger aria-label="Loadout slot" className="w-full">
					<SelectValue placeholder="Select a slot" />
				</SelectTrigger>
				<SelectContent>
					{slotItems.map((o) => (
						<SelectItem key={o.value} value={o.value}>
							{o.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</>
	);
}

/** equip_item.php: put the inspected copy into a preset slot. */
export function EquipPanel({
	itemId,
	slots,
	onDone,
}: {
	itemId: string;
	slots: LoadoutSlotDef[];
	onDone: () => void;
}) {
	const invalidate = useInvalidateInventory();
	const [preset, setPreset] = useState("0");
	const [slot, setSlot] = useState<string | null>(
		slots.length === 1 ? String(slots[0]?.slot) : null
	);
	const equip = useMutation({
		mutationFn: () =>
			api.put(`/api/inventory/loadout/${preset}/${slot}`, {
				inventoryId: itemId,
			}),
		onError: toastError,
		onSuccess: async () => {
			toast.success(`Equipped to Loadout ${PRESETS[Number(preset)]}`);
			await invalidate();
			onDone();
		},
	});
	return (
		<div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
			<EquipTargetSelects
				onPreset={setPreset}
				onSlot={setSlot}
				preset={preset}
				slot={slot}
				slots={slots}
			/>
			<Button
				className="sm:col-span-2"
				disabled={!slot || equip.isPending}
				onClick={() => equip.mutate()}
			>
				Equip
			</Button>
		</div>
	);
}
