"use client";

import type { InventoryRow, LoadoutSlotView } from "@hype/contracts/inventory";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { INVENTORY_KEY } from "@/components/inventory/hooks";
import type { SlotChange } from "@/components/inventory/loadout-changes";
import { useSaveSlots } from "@/components/inventory/use-loadout";
import { dyesOfSlots, sameValue } from "@/components/name-tags/name-fit";
import {
	NAME_TAG_SLOT,
	type NameSlot,
	type NameSlots,
	type SlotValue,
} from "@/components/name-tags/types";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { NameCard } from "./name-card";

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
 * of its two tag slots, saved like the other slots. The slot after the name
 * appears when the server lists it (`NAME_TAG_SLOT.back`).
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

	const save = useSaveSlots();
	const changeTo = (slot: NameSlot, value: SlotValue): SlotChange[] => {
		const view = views.find((v) => v.slot === NAME_TAG_SLOT[slot]);
		if (!view) {
			return [];
		}
		if (value === null) {
			return [{ body: null, slot: view }];
		}
		if (value === "random") {
			return [{ body: { random: true }, slot: view }];
		}
		const row = options.data?.items.find((r) => r.id === value.inventoryId);
		return row
			? [
					{
						body: { inventoryId: row.id },
						item: row,
						itemId: row.itemId,
						slot: view,
					},
				]
			: [];
	};
	const onSave = (next: NameSlots) => {
		const changes = (["front", "back"] as const)
			.filter((slot) => !sameValue(next[slot], saved[slot]))
			// The emptied slot first, so a moved tag is never in both.
			.sort((a, b) => Number(next[a] !== null) - Number(next[b] !== null))
			.flatMap((slot) => changeTo(slot, next[slot]));
		if (changes.length > 0) {
			save.mutate({ changes, preset });
		}
		setPicking(null);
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
		rebirths: me.rebirths,
		steamId: profile.steamId,
	};
	const dyes = dyesOfSlots(views);
	return (
		<>
			<NameCard
				activePreset={activePreset}
				dyes={dyes}
				hasBackSlot={Boolean(back)}
				onPick={setPicking}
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
					onClose={() => setPicking(null)}
					onSave={onSave}
					owned={options.data?.items}
					preset={preset}
					self={self}
					slot={picking}
					slots={saved}
				/>
			) : null}
		</>
	);
}
