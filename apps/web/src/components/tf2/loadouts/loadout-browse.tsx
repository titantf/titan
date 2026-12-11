"use client";

// Browse: every public loadout as a card with its dressed merc, newest or
// most saved first, for one class or all nine. The order and the class live
// in the address, so a filtered wall can be shared.

import type { BrowseSort } from "@hype/contracts/tf2-creations/index";
import type { TfClass } from "@hype/tf-stage";
import { isTfClass } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { useSearchParams } from "next/navigation";

import { useMe } from "@/hooks/use-me";

import { Choice } from "../choice";
import { CLASS_CHOICE } from "../class-picker";
import { CLASSES, classTitle } from "../classes";
import { LoadoutCard } from "./loadout-card";
import { LoadoutGrid, NoLoadouts } from "./loadout-grid";
import { pageItems, useBrowseLoadouts, useSavedSlugs } from "./loadout-queries";

const SORTS: readonly { id: BrowseSort; name: string }[] = [
	{ id: "new", name: "New" },
	{ id: "saves", name: "Most saved" },
];

/** A class of the filter: as wide as its name on a phone, a column from
 * tablet up. */
const CLASS_PILL = cn(CLASS_CHOICE, "px-3 sm:px-1");

/** Rewrites one key of the address in place; an empty value drops it. */
function writeParam(key: string, value: string) {
	const query = new URLSearchParams(window.location.search);
	if (value) {
		query.set(key, value);
	} else {
		query.delete(key);
	}
	window.history.replaceState(null, "", `?${query.toString()}`);
}

function Filters({ cls, sort }: { cls: TfClass | null; sort: BrowseSort }) {
	return (
		<div className="space-y-2">
			<fieldset aria-label="Order" className="flex min-w-0 gap-1.5">
				{SORTS.map((entry) => (
					<Choice
						className="h-9 px-3.5 text-sm font-medium"
						key={entry.id}
						on={entry.id === sort}
						onClick={() =>
							writeParam("sort", entry.id === "new" ? "" : entry.id)
						}
					>
						{entry.name}
					</Choice>
				))}
			</fieldset>
			<fieldset
				aria-label="Class"
				className="flex min-w-0 flex-wrap gap-1.5 sm:grid sm:grid-cols-10"
			>
				<Choice
					className={CLASS_PILL}
					on={cls === null}
					onClick={() => writeParam("cls", "")}
				>
					All
				</Choice>
				{CLASSES.map((entry) => (
					<Choice
						className={CLASS_PILL}
						key={entry.id}
						on={entry.id === cls}
						onClick={() => writeParam("cls", entry.id)}
					>
						{entry.name}
					</Choice>
				))}
			</fieldset>
		</div>
	);
}

export function LoadoutBrowse() {
	const { data: me } = useMe();
	const params = useSearchParams();
	const sort: BrowseSort = params.get("sort") === "saves" ? "saves" : "new";
	const picked = params.get("cls") ?? "";
	const cls = isTfClass(picked) ? picked : null;
	const query = useBrowseLoadouts({ cls, sort });
	const savedSlugs = useSavedSlugs(Boolean(me));
	const rows = pageItems(query.data);
	const backTo = `/loadout?${params.toString()}`;

	return (
		<div className="space-y-4">
			<Filters cls={cls} sort={sort} />
			<LoadoutGrid
				card={(row) => (
					<LoadoutCard
						backTo={backTo}
						row={row}
						saved={savedSlugs.has(row.slug)}
						viewerId={me?.user.id}
					/>
				)}
				empty={
					<NoLoadouts
						title={
							cls ? `No ${classTitle(cls)} loadouts yet` : "No loadouts yet"
						}
					/>
				}
				errorTitle="Couldn't load the loadouts"
				query={query}
				rows={rows}
			/>
		</div>
	);
}
