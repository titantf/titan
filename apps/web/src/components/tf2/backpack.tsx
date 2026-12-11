"use client";

// The backpack of the open slot: every TF2 item the class can put there,
// searchable by name. A cosmetic slot can also be left empty; a weapon slot
// left alone wears stock, which leads its list.

import type { ClassCatalog, ItemPick } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { CircleSlashIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Tf2EmptyTile, Tf2ItemTile } from "./item-tile";
import type { SlotId } from "./loadout-kit";
import { isWeaponSlot, poolFor, SLOTS, searchPool } from "./loadout-kit";

/** Tiles shown before "Show more": enough to fill the panel twice. */
const PAGE = 96;

const TILE =
	"min-w-0 rounded-xl p-1 outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring aria-pressed:bg-brand/20";

export function Backpack({
	catalog,
	className,
	onPick,
	pick,
	slot,
}: {
	catalog: ClassCatalog;
	className?: string;
	/** Undefined empties the slot (stock, in a weapon slot). */
	onPick: (pick: ItemPick | undefined) => void;
	/** What the slot holds now. */
	pick: ItemPick | undefined;
	slot: SlotId;
}) {
	const [search, setSearch] = useState("");
	const [shown, setShown] = useState(PAGE);
	const pool = useMemo(() => poolFor(catalog, slot), [catalog, slot]);
	const found = useMemo(() => searchPool(pool, search), [pool, search]);
	const weapon = isWeaponSlot(slot);
	const stock = weapon ? catalog.stock[slot] : undefined;
	const slotName = SLOTS.find((entry) => entry.id === slot)?.name ?? slot;

	return (
		<section
			aria-label={`${slotName} items`}
			className={cn("min-w-0", className)}
		>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<h2 className="font-display font-extrabold text-xl uppercase leading-none">
					{slotName}
					<span className="ml-2 align-middle font-medium font-sans text-muted-foreground text-sm normal-case">
						{found.length} {found.length === 1 ? "item" : "items"}
					</span>
				</h2>
				<div className="relative w-full sm:w-64">
					<SearchIcon
						aria-hidden
						className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						aria-label={`Search ${slotName}`}
						className="pl-9"
						onChange={(event) => {
							setSearch(event.target.value);
							setShown(PAGE);
						}}
						placeholder="Search by name"
						type="search"
						value={search}
					/>
				</div>
			</div>
			<div className="grid max-h-[26rem] grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-1 overflow-y-auto rounded-2xl bg-muted/50 p-2">
				{weapon || search ? null : (
					<button
						aria-label="Leave empty"
						aria-pressed={pick === undefined}
						className={TILE}
						onClick={() => onPick(undefined)}
						title="Leave empty"
						type="button"
					>
						<Tf2EmptyTile>
							<CircleSlashIcon aria-hidden className="size-5" />
						</Tf2EmptyTile>
					</button>
				)}
				{found.slice(0, shown).map(({ defindex, entry }) => {
					const isStock = defindex === stock;
					const picked = pick ? pick.defindex === defindex : isStock && weapon;
					return (
						<button
							aria-label={isStock ? `${entry.n} (stock)` : entry.n}
							aria-pressed={picked}
							className={TILE}
							key={defindex}
							onClick={() =>
								onPick(isStock ? undefined : { defindex, paint: pick?.paint })
							}
							title={entry.n}
							type="button"
						>
							<Tf2ItemTile
								icon={entry.i ?? ""}
								paint={picked ? pick?.paint : undefined}
							/>
						</button>
					);
				})}
				{found.length === 0 ? (
					<p className="col-span-full p-6 text-center text-muted-foreground text-sm">
						No {slotName.toLowerCase()} item is called that.
					</p>
				) : null}
			</div>
			{found.length > shown ? (
				<Button
					className="mt-2 w-full"
					onClick={() => setShown((count) => count + PAGE * 2)}
					variant="secondary"
				>
					Show more ({found.length - shown} left)
				</Button>
			) : null}
		</section>
	);
}
