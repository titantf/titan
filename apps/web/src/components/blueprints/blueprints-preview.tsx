"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { toast } from "@/lib/toast";

import { BlueprintsView } from "./blueprints-view";
import { autoFill } from "./fill";
import { FREE_TEXT } from "./labels";
import { limitLeft } from "./rules";
import { SAMPLE_BLUEPRINTS } from "./sample-blueprints";
import {
	type SampleState,
	STALE_BLUEPRINT,
	sampleCraft,
	sampleFree,
	sampleState,
	staleItem,
} from "./sample-state";
import type { CraftRecord } from "./types";
import { Workbench } from "./workbench";

/**
 * Blueprints on sample data (dev preview, no API call). Every action works:
 * filter, open a blueprint, free a locked item, fill the slots, confirm, and
 * the craft removes the inputs, adds the result and lands in "Your last
 * crafts".
 */
export function BlueprintsPreview({
	now,
	state,
	open,
}: {
	/** Start of the current hour, computed once on the server. */
	now: number;
	state: SampleState;
	/** A blueprint id to open the workbench on. */
	open?: string;
}) {
	const [crafting, setCrafting] = useState(() => sampleState(now, state));
	const [openId, setOpenId] = useState<string | null>(
		open ?? (state === "stale" ? STALE_BLUEPRINT : null)
	);
	const [pending, setPending] = useState(false);
	const [result, setResult] = useState<CraftRecord | null>(null);
	const crafts = useRef(0);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	const blueprint = SAMPLE_BLUEPRINTS.find((b) => b.id === openId);
	// The "stale" state: a filled sheet where one picked item was sold since.
	const stale = useMemo(() => {
		const target = SAMPLE_BLUEPRINTS.find((b) => b.id === STALE_BLUEPRINT);
		const start = sampleState(now, state);
		if (state !== "stale" || !target || !start) {
			return null;
		}
		const sold = staleItem(now);
		return {
			gone: { [sold.id]: "sold" as const },
			picks: { ...autoFill(target, start.inventory).picks, "in:3": sold },
		};
	}, [now, state]);

	const show = (id: string | null) => {
		clearTimeout(timer.current);
		setPending(false);
		setResult(null);
		setOpenId(id);
		window.scrollTo({ top: 0 });
	};

	if (!blueprint) {
		return (
			<BlueprintsView
				blueprints={SAMPLE_BLUEPRINTS}
				onOpen={(b) => show(b.id)}
				state={crafting}
			/>
		);
	}
	return (
		<Workbench
			blueprint={blueprint}
			gone={stale?.gone}
			history={crafting?.history ?? []}
			initialPicks={blueprint.id === STALE_BLUEPRINT ? stale?.picks : undefined}
			inventory={crafting?.inventory ?? []}
			key={blueprint.id}
			limit={limitLeft(blueprint, crafting?.craftedToday ?? {})}
			onAgain={() => setResult(null)}
			onBack={() => show(null)}
			onCraft={(_request, items) => {
				if (!crafting) {
					return;
				}
				setPending(true);
				// The pause stands in for the request; the server rolls the result.
				// The clock is read here, in the event, never during a render.
				timer.current = setTimeout(() => {
					crafts.current += 1;
					const done = sampleCraft(
						blueprint,
						items,
						crafting,
						crafts.current,
						new Date().toISOString()
					);
					setCrafting(done.state);
					setResult(done.record);
					setPending(false);
				}, 900);
			}}
			onFree={(item, lock) => {
				setCrafting((prev) => prev && sampleFree(prev, item.id, lock));
				toast.success(FREE_TEXT[lock].done);
			}}
			pending={pending}
			result={result}
			viewer={crafting?.viewer ?? null}
		/>
	);
}
