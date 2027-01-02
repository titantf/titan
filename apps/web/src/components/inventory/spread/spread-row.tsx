"use client";

// "Use on all classes" (#1912), in the footer of the slot's window: one press
// gives the item with its whole look to every class that can wear it, in the
// open preset. A class with no room is asked about in the panel (spread-panel).

import type { ClassCatalog, TfClass } from "@hype/tf-stage";
import { useEffect, useRef, useState } from "react";

import { CLASSES, classTitle } from "@/components/tf2/classes";
import type { KitItem, SlotId } from "@/components/tf2/loadout-kit";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";

import type { ClassWear } from "../class-wear";
import { useLoadout } from "../use-loadout";
import { ClassRow } from "./class-row";
import {
	type Catalogs,
	cantText,
	fitsOf,
	isForOneClass,
	lookSwaps,
	type SpreadStart,
	type Swap,
	stepsFor,
	swapsOf,
	wearersOf,
} from "./spread-item";
import { saveOf, useClassLists, useSpreadSave, useWears } from "./use-spread";

/** Says why there is nothing left to do; undefined while there is. */
function doneText(
	catalogs: Catalogs,
	item: KitItem,
	slot: SlotId,
	wears: readonly ClassWear[]
): string | undefined {
	const fits = fitsOf(catalogs, item, slot);
	if (swapsOf(stepsFor({ catalogs, fits, wears })).length > 0) {
		return;
	}
	const can = CLASSES.filter(({ id }) => fits[id]);
	return can.length === 1
		? `Only the ${can[0]?.name} can have it`
		: "On every class that can have it";
}

interface RowProps {
	cls: TfClass;
	item: KitItem;
	/** The item as its slot names it. */
	name: string;
	/** Opens the panel with the classes. */
	onChoose: (start: SpreadStart) => void;
	preset: number;
	slot: SlotId;
}

export function SpreadRow({
	catalog,
	...row
}: RowProps & {
	/** The item list of the class. */
	catalog: ClassCatalog;
}) {
	return isForOneClass(catalog, row.item) ? (
		<OneClassRow {...row} />
	) : (
		<ClassesRow {...row} />
	);
}

/** The item of one class has no other class to go to, only other presets. */
function OneClassRow({ cls, onChoose }: RowProps) {
	const presets = useLoadout().data?.presets.length ?? 1;
	const more = () => onChoose({ every: true, ticked: [cls] });
	return (
		<ClassRow
			busy={false}
			choose="Use in other presets"
			done={`Only the ${classTitle(cls)} can have it`}
			looks={0}
			onAll={more}
			onChoose={presets > 1 ? more : undefined}
			onUpdate={more}
			wearers={[]}
		/>
	);
}

function ClassesRow({ cls, item, name, onChoose, preset, slot }: RowProps) {
	const { lists, load } = useClassLists(slot, false);
	const { wears } = useWears([preset]);
	const save = useSpreadSave([preset]);
	const [loading, setLoading] = useState(false);
	// One press sends one request, however fast the second one comes.
	const busy = useRef(false);
	// The item and the classes as they are once the lists have loaded.
	const latest = useRef({ item, wears });
	const live = useRef(false);
	useEffect(() => {
		latest.current = { item, wears };
	});
	useEffect(() => {
		live.current = true;
		return () => {
			live.current = false;
		};
	}, []);

	const send = (swaps: readonly Swap[], about?: string) => {
		if (busy.current || swaps.length === 0) {
			return;
		}
		busy.current = true;
		save.mutate(saveOf(swaps, `${name}: saved on`, about), {
			onSettled: () => {
				busy.current = false;
			},
		});
	};

	const giveAll = (catalogs: Catalogs) => {
		const now = latest.current;
		const fits = fitsOf(catalogs, now.item, slot);
		const steps = stepsFor({ catalogs, fits, wears: now.wears ?? [] });
		if (!steps.some(({ state }) => state === "replaces")) {
			send(swapsOf(steps), cantText(fits, now.item));
		} else if (live.current) {
			onChoose({ every: false, ticked: steps.map((step) => step.cls) });
		} else {
			toast.info("Some classes have no free slot", {
				description: "Open the item again to choose what it replaces.",
			});
		}
	};

	const pressAll = async () => {
		if (busy.current) {
			return;
		}
		busy.current = true;
		setLoading(true);
		const catalogs = await load().catch((error: unknown) => {
			toast.error("The items of the other classes did not load", {
				description: errorMessage(error),
			});
		});
		busy.current = false;
		setLoading(false);
		if (catalogs) {
			giveAll(catalogs);
		}
	};

	const others = wears?.filter((wear) => wear.cls !== cls) ?? [];
	const looks = lookSwaps(others, item);

	return (
		<ClassRow
			busy={loading || save.isPending}
			disabled={!wears}
			done={lists && wears && doneText(lists, item, slot, wears)}
			looks={looks.length}
			onAll={pressAll}
			onChoose={() => onChoose({ every: false, ticked: [] })}
			onUpdate={() => send(looks)}
			wearers={wearersOf(others, item)}
		/>
	);
}
