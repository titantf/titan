"use client";

import { CHEMISTRY_SET_TYPE } from "@hype/contracts/chemistry-rules";
import { Button } from "@hype/ui/components/button";
import { FlaskConicalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import type { InventoryRow } from "@/components/inventory/types";
import { toast } from "@/lib/toast";

import { useChemistry, useStartSet } from "./hooks";
import { setNote } from "./set-note";

type Item = Pick<InventoryRow, "id" | "itemId" | "type" | "wrap">;

/* The bench is a chunk of its own, loaded on first open. */
const BenchDialog = dynamic(
	() => import("./bench-dialog").then((m) => m.BenchDialog),
	{ ssr: false }
);

/** An unopened set starts right here; when it can't yet, the bench opens. */
function StartSet({ item, onDone }: { item: Item; onDone: () => void }) {
	const { data } = useChemistry();
	const [benchOpen, setBenchOpen] = useState(false);
	const benchMounted = useOpenedOnce(benchOpen);
	const start = useStartSet(() => {
		toast.success("Set started", {
			description: "It is on your bench on the Chemistry page.",
		});
		onDone();
	});
	const sets = data?.unopened ?? [];
	// Two copies of a set say the same, so another copy's line will do.
	const set =
		sets.find((s) => s.inventoryId === item.id) ??
		sets.find((s) => s.set.itemId === item.itemId);
	if (!set) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
			<FlaskConicalIcon className="size-4 shrink-0" />
			<p className="min-w-0 flex-1 basis-48">{setNote(set)}</p>
			{set.blocked ? (
				<Button onClick={() => setBenchOpen(true)} size="sm" variant="outline">
					Open your bench
				</Button>
			) : (
				<Button
					disabled={start.isPending}
					onClick={() => start.mutate(item.id)}
					size="sm"
				>
					Start this set
				</Button>
			)}
			{benchMounted ? (
				<BenchDialog
					blocked={set.blocked}
					onOpenChange={setBenchOpen}
					onStart={() => start.mutate(item.id)}
					open={benchOpen}
					runs={data?.active ?? []}
					starting={start.isPending}
				/>
			) : null}
		</div>
	);
}

/**
 * Chemistry in the owner's view of an item: an unopened set starts here; an
 * item with a set running for it shows the set's progress, which links to
 * the bench.
 */
export function ChemistryInventoryLink({
	item,
	onDone,
}: {
	item: Item;
	/** The set left the inventory. */
	onDone: () => void;
}) {
	const isSet = item.type === CHEMISTRY_SET_TYPE;
	const query = useChemistry();
	if (isSet) {
		// A wrapped present is unwrapped first.
		return item.wrap ? null : <StartSet item={item} onDone={onDone} />;
	}
	const runs = (query.data?.active ?? []).filter(
		(r) => r.target.itemId === item.itemId
	);
	if (runs.length === 0) {
		return null;
	}
	return (
		<Link
			className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm hover:bg-muted"
			href="/chemistry"
		>
			<FlaskConicalIcon className="size-4 shrink-0" />
			{runs
				.map((r) => `${r.rarity} set on your bench: ${r.added} of ${r.needed}`)
				.join(", ")}
		</Link>
	);
}
