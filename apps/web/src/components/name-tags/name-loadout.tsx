"use client";

import type { InventoryRow, LoadoutSlotView } from "@hype/contracts/inventory";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import {
	INVENTORY_KEY,
	useInvalidateInventory,
} from "@/components/inventory/hooks";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

import { NameCard } from "./name-card";
import { dyesOfSlots, sameValue } from "./name-fit";
import type { NameSlot, NameSlots, SlotValue } from "./types";
import { NAME_TAG_SLOT } from "./types";

/* The tag picker is a dialog: a chunk of its own, loaded on first open. */
const NameTagPicker = dynamic(
	() => import("./name-tag-picker").then((m) => m.NameTagPicker),
	{ ssr: false }
);

const TAG_CATEGORY = "Name Tag";
/** The two tag slots: the card draws them itself, not as plain tiles. */
const TAG_SLOT_IDS: readonly number[] = Object.values(NAME_TAG_SLOT);

const slotValue = (view: LoadoutSlotView | undefined): SlotValue => {
	if (view?.random) {
		return "random";
	}
	return view?.item ?? null;
};

/**
 * The loadout's "Name" group with live data: the name card, and the picker
 * of its two tag slots. Same endpoints as the other slots. The slot after
 * the name appears when the server lists it (`NAME_TAG_SLOT.back`).
 */
export function NameLoadout({
	activePreset,
	preset,
	renderSlot,
	slots: views,
}: {
	activePreset: number;
	preset: number;
	/** The loadout's own tile, for the group's other slots (the dyes). */
	renderSlot: (slot: LoadoutSlotView) => ReactNode;
	slots: LoadoutSlotView[];
}) {
	const { data: me } = useMe();
	const invalidate = useInvalidateInventory();
	const [picking, setPicking] = useState<NameSlot | null>(null);
	const pickerMounted = useOpenedOnce(picking !== null);
	const back = views.find((view) => view.slot === NAME_TAG_SLOT.back);
	const saved: NameSlots = {
		back: slotValue(back),
		front: slotValue(views.find((view) => view.slot === NAME_TAG_SLOT.front)),
	};

	const options = useQuery({
		enabled: picking !== null,
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>("/api/inventory/loadout/options", {
				category: TAG_CATEGORY,
			}),
		queryKey: [...INVENTORY_KEY, "loadout-options", TAG_CATEGORY],
	});

	const write = (slot: NameSlot, value: SlotValue) => {
		const path = `/api/inventory/loadout/${preset}/${NAME_TAG_SLOT[slot]}`;
		if (value === null) {
			return api.delete(path);
		}
		return api.put(
			path,
			value === "random" ? { random: true } : { inventoryId: value.inventoryId }
		);
	};
	const save = useMutation({
		mutationFn: async (next: NameSlots) => {
			// The emptied slot first, so a moved tag is never in both.
			const [first, second] = (["front", "back"] as const)
				.filter((slot) => !sameValue(next[slot], saved[slot]))
				.sort((a, b) => Number(next[a] !== null) - Number(next[b] !== null));
			if (first) {
				await write(first, next[first]);
			}
			if (second) {
				await write(second, next[second]);
			}
		},
		onSuccess: async () => {
			await invalidate();
			setPicking(null);
		},
	});
	const open = (slot: NameSlot | null) => {
		save.reset();
		setPicking(slot);
	};

	const profile = me?.profile;
	if (!(me && profile)) {
		return <Skeleton className="h-48 w-full rounded-lg md:col-span-2" />;
	}
	const self = {
		avatar: profile.avatar,
		level: me.level,
		name: profile.name,
		nameColor: profile.nameColor,
		steamId: profile.steamId,
	};
	const dyes = dyesOfSlots(views);
	return (
		<>
			<NameCard
				activePreset={activePreset}
				dyes={dyes}
				hasBackSlot={Boolean(back)}
				onPick={open}
				preset={preset}
				self={self}
				slots={saved}
			>
				{views
					.filter((view) => !TAG_SLOT_IDS.includes(view.slot))
					.map(renderSlot)}
			</NameCard>
			{pickerMounted ? (
				<NameTagPicker
					dyes={dyes}
					hasBackSlot={Boolean(back)}
					loadError={
						options.error ? (
							<QueryError
								error={options.error}
								onRetry={() => options.refetch()}
								title="Couldn't load your items"
							/>
						) : null
					}
					onClose={() => open(null)}
					onSave={(next) => save.mutate(next)}
					owned={options.data?.items}
					preset={preset}
					saveError={
						save.error
							? save.error.message || "Something went wrong. Please try again."
							: null
					}
					saving={save.isPending}
					self={self}
					slot={picking}
					slots={saved}
				/>
			) : null}
		</>
	);
}
