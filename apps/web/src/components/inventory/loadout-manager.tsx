"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { useMutation, useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { NameLoadout } from "@/components/name-tags/name-loadout";
import { NAME_TAG_SLOT } from "@/components/name-tags/types";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { ChatBubbleLoadout } from "./chat-bubble-loadout";
import { PRESETS } from "./constants";
import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";

import { ItemGridSkeleton } from "./item-tile";
import { EmptyPoolNote, SlotTile } from "./loadout-slot-tile";
import type { LoadoutResponse, LoadoutSlotView } from "./types";

/* The item picker is a dialog: a chunk of its own, loaded on first open. */
const SlotPicker = dynamic(
	() => import("./slot-picker").then((m) => m.SlotPicker),
	{ ssr: false }
);

export const LOADOUT_KEY = [...INVENTORY_KEY, "loadout"] as const;

/** The loadout group drawn as a numbered list (the !cb keys in game). */
const CHAT_BUBBLE_GROUP = "Chat Bubbles";

/**
 * loadout.php: 8 presets of every in-game slot with item picker. `look` puts the site
 * look's cards (components/flair/profile-look.tsx) first in the same grid,
 * so the website and in-game slots are one loadout.
 */
export function LoadoutManager({ look }: { look?: ReactNode } = {}) {
	const invalidate = useInvalidateInventory();
	const [tab, setTab] = useState<number | null>(null);
	const [picking, setPicking] = useState<{
		preset: number;
		slot: LoadoutSlotView;
	} | null>(null);
	const pickerMounted = useOpenedOnce(picking !== null);

	const query = useQuery({
		queryFn: () => api.get<LoadoutResponse>("/api/inventory/loadout"),
		queryKey: LOADOUT_KEY,
	});
	const active = query.data?.activePreset ?? 0;
	const preset = tab ?? active;

	const setActive = useMutation({
		mutationFn: (value: number) =>
			api.patch("/api/inventory/loadout/active", { preset: value }),
		onError: toastError,
		onSuccess: async (_r, value) => {
			toast.success(`Current preset set to ${PRESETS[value]}`);
			await invalidate();
		},
	});

	const clear = useMutation({
		mutationFn: (value: number) =>
			api.delete<{ cleared: number }>(`/api/inventory/loadout/${value}`),
		onError: toastError,
		onSuccess: async (_r, value) => {
			toast.success(`Preset ${PRESETS[value]} cleared`);
			await invalidate();
		},
	});

	const current = query.data?.presets.find((p) => p.preset === preset);
	const groups = new Map<string, LoadoutSlotView[]>();
	for (const slot of current?.slots ?? []) {
		groups.set(slot.group, [...(groups.get(slot.group) ?? []), slot]);
	}
	// The group of the name tags is drawn as the name card: its slots, the
	// name and a live preview (components/name-tags).
	const nameGroup = current?.slots.find(
		(slot) => slot.slot === NAME_TAG_SLOT.front
	)?.group;
	const nameSlots = nameGroup ? groups.get(nameGroup) : undefined;
	if (nameGroup) {
		groups.delete(nameGroup);
	}

	return (
		<div className="space-y-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<Tabs onValueChange={(v) => setTab(Number(v))} value={String(preset)}>
					<TabsList>
						{PRESETS.map((letter, i) => (
							<TabsTrigger key={letter} value={String(i)}>
								{letter}
								{i === active ? (
									<span className="ml-1 size-1.5 rounded-full bg-success" />
								) : null}
							</TabsTrigger>
						))}
					</TabsList>
				</Tabs>
				<div className="flex items-center gap-2">
					<span className="shrink-0 whitespace-nowrap text-muted-foreground text-sm">
						Current preset
					</span>
					<Select
						disabled={!query.data || setActive.isPending}
						onValueChange={(v) => setActive.mutate(Number(v))}
						value={String(active)}
					>
						<SelectTrigger aria-label="Current preset" className="w-20">
							<SelectValue>{(v: string) => PRESETS[Number(v)]}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{PRESETS.map((letter, i) => (
								<SelectItem key={letter} value={String(i)}>
									{letter}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			</div>

			<div className="flex items-center justify-between">
				<h2 className="font-medium">Preset {PRESETS[preset]}</h2>
				<ConfirmButton
					confirmLabel="Clear"
					description={
						<>
							Every in-game slot of this preset will be unequipped.
							{look ? " Your look on the site stays as it is." : null}
						</>
					}
					destructive
					onConfirm={() => clear.mutate(preset)}
					title={`Clear preset ${PRESETS[preset]}?`}
				>
					Clear
				</ConfirmButton>
			</div>

			{query.isPending ? <ItemGridSkeleton count={32} /> : null}
			{query.error ? (
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load your loadout"
				/>
			) : null}
			<div className="grid gap-4 md:grid-cols-2">
				{look}
				{nameSlots ? (
					<NameLoadout
						activePreset={active}
						preset={preset}
						renderSlot={(slot) => (
							<SlotTile
								key={slot.slot}
								onClick={() => setPicking({ preset, slot })}
								slot={slot}
							/>
						)}
						slots={nameSlots}
					/>
				) : null}
				{[...groups.entries()].map(([group, slots]) => (
					<section className="rounded-lg bg-tint p-3" key={group}>
						<div className="mb-2 flex items-center justify-between gap-2">
							<h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
								{group}
							</h3>
							{look ? (
								<span className="rounded-full bg-tint px-2 py-0.5 font-medium text-[10px] text-muted-foreground">
									In game, preset {PRESETS[preset]}
								</span>
							) : null}
						</div>
						{group === CHAT_BUBBLE_GROUP ? (
							<ChatBubbleLoadout
								onPick={(slot) => setPicking({ preset, slot })}
								preset={preset}
								slots={slots}
							/>
						) : (
							<div className="flex flex-wrap gap-2">
								{slots.map((slot) => (
									<SlotTile
										key={slot.slot}
										onClick={() => setPicking({ preset, slot })}
										slot={slot}
									/>
								))}
							</div>
						)}
						<EmptyPoolNote slots={slots} />
					</section>
				))}
			</div>

			{pickerMounted ? (
				<SlotPicker onClose={() => setPicking(null)} target={picking} />
			) : null}
		</div>
	);
}
