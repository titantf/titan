"use client";

import { CHEMISTRY_SET_TYPE } from "@hype/contracts/chemistry-rules";
import { FlaskConicalIcon } from "lucide-react";
import Link from "next/link";

import { useChemistry } from "./hooks";

/**
 * Inventory entry points to /chemistry (owner view of an item): an unopened
 * set links to the page to start it; an item with a set running for it shows
 * the set's progress.
 */
export function ChemistryInventoryLink({
	item,
}: {
	item: { itemId: string; type: string };
}) {
	const isSet = item.type === CHEMISTRY_SET_TYPE;
	const query = useChemistry();
	const runs = isSet
		? []
		: (query.data?.active ?? []).filter((r) => r.target.itemId === item.itemId);
	if (!isSet && runs.length === 0) {
		return null;
	}
	return (
		<Link
			className="bg-muted/60 hover:bg-muted flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
			href="/chemistry"
		>
			<FlaskConicalIcon className="size-4 shrink-0" />
			{isSet
				? "Start this set on the Chemistry page"
				: runs
						.map(
							(r) => `${r.rarity} set on your bench: ${r.added} of ${r.needed}`
						)
						.join(", ")}
		</Link>
	);
}
