"use client";

// The backpack of the open slot: every TF2 item the class can put there, with
// the site's one search, filter and sort bar (#1910). Its first tile leaves
// the slot empty: in game the player keeps their own Steam item there. An item
// with no picture yet shows its name. For a random slot it ticks the items of
// the player's selection instead (#2285).

import type { WeaponCounts } from "@hype/contracts/tf2-creations/active";
import type { ClassCatalog, TeamId } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { ListReset } from "@hype/ui/components/list-reset";
import { cn } from "@hype/ui/lib/utils";
import { StarIcon, UserIcon } from "lucide-react";

import { ListBar, ListLine, NoMatch } from "@/components/items/picker/list-bar";
import {
	Tf2EmptyTile,
	Tf2ItemTile,
	Tf2NameTile,
} from "@/components/items/tf2-item-tile";
import { countLabel, formatNumber } from "@/lib/format";

import { sameItem, wornEntry } from "./gold-items";
import { cardName, wornTone } from "./item-quality";
import {
	isWeaponSlot,
	type KitItem,
	nextItem,
	SLOTS,
	type SlotId,
} from "./loadout-kit";
import { rememberPick, setFavourite } from "./picker-marks";
import { itemKey, type PickMarks } from "./pool-filters";
import { rankedName, strangeLook } from "./strange-pick";
import { useLookNames } from "./use-look-names";
import { usePoolList } from "./use-pool-list";
import { wornFigure } from "./worn-figure";
import { wornLook, wornWords } from "./worn-look";

const TILE =
	"min-w-0 rounded-xl p-1 outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring aria-pressed:bg-brand/20";

const NONE: readonly KitItem[] = [];

export function Backpack({
	catalog,
	className,
	counts,
	listClassName,
	onPick,
	pick,
	selection,
	slot,
	taken = false,
	team,
}: {
	catalog: ClassCatalog;
	className?: string;
	/** What the player's own Strange weapons counted. */
	counts?: WeaponCounts;
	/** For the tiles' own box, such as another height. */
	listClassName?: string;
	/** Undefined empties the slot: the player's own item, in game. With a
	 * `selection`, the item to tick or to untick. */
	onPick: (pick: KitItem | undefined) => void;
	/** What the slot holds now. */
	pick?: KitItem | undefined;
	/** The items ticked here, any number of them, in place of one pick. */
	selection?: readonly KitItem[];
	slot: SlotId;
	/** The slot holds something that is not in this list: a kept weapon, or a
	 * random item. */
	taken?: boolean;
	/** The team shown, for the colour a team paint leaves. */
	team: TeamId;
}) {
	const list = usePoolList(catalog, slot);
	const stock = isWeaponSlot(slot) ? catalog.stock[slot] : undefined;
	const slotName = SLOTS.find((entry) => entry.id === slot)?.name ?? slot;
	const on = selection ?? (pick ? [pick] : NONE);
	const namesOf = useLookNames(on);
	const all = countLabel(list.total, "item");

	return (
		<section
			aria-label={`${slotName} items`}
			className={cn("min-w-0", className)}
		>
			<div className="mb-3 flex min-h-8 items-center justify-between gap-2">
				<h2 className="font-display font-extrabold text-xl uppercase leading-none">
					{slotName}
				</h2>
				{pick ? <FavouriteButton marks={list.marks} pick={pick} /> : null}
			</div>
			<div className="mb-2 space-y-2" {...list.pending}>
				<ListBar
					{...list.choices}
					onClear={list.clear}
					search={{
						label: `Search ${slotName}`,
						onChange: list.find,
						placeholder: "Search by name",
						value: list.search,
					}}
					shown={list.matching}
				/>
				<ListLine
					action={<ListReset changed={list.changed} onReset={list.reset} />}
					status={
						list.matching === list.total
							? all
							: `${formatNumber(list.matching)} of ${all}`
					}
				>
					{list.medals > 0 ? (
						<Button onClick={list.showMedals} size="sm" variant="ghost">
							Show {countLabel(list.medals, "medal")}
						</Button>
					) : null}
				</ListLine>
			</div>
			<div
				className={cn(
					"grid max-h-[26rem] grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-1 overflow-y-auto rounded-2xl bg-muted/50 p-2",
					listClassName
				)}
				{...list.pending}
			>
				{list.search || selection ? null : (
					<button
						aria-label="Your own Steam item"
						aria-pressed={pick === undefined && !taken}
						className={TILE}
						onClick={() => onPick(undefined)}
						title="Your own Steam item"
						type="button"
					>
						<Tf2EmptyTile>
							<span className="flex flex-col items-center gap-1 font-medium text-[11px] leading-tight">
								<UserIcon aria-hidden className="size-5" />
								Your own
							</span>
						</Tf2EmptyTile>
					</button>
				)}
				{list.items.map((item) => {
					const { australium, defindex, entry } = item;
					const isStock = defindex === stock && !australium;
					// The picked one stands there as it is worn, with all it has on.
					const worn = on.find((one) => sameItem(one, item));
					const names = worn && namesOf(slot, worn);
					const strange = worn && strangeLook(slot, worn, counts);
					const look = worn && wornLook(worn, names, strange);
					const name = worn
						? rankedName(cardName(worn, entry.n, names?.skin), strange)
						: entry.n;
					const words = look ? wornWords(name, look, worn.paint) : name;
					return (
						<button
							aria-label={isStock ? `${words} (stock)` : words}
							aria-pressed={worn !== undefined}
							className={TILE}
							key={itemKey(item)}
							onClick={() => {
								if (!(selection && worn)) {
									rememberPick(itemKey(item));
								}
								onPick(worn ?? nextItem(slot, item, pick));
							}}
							type="button"
						>
							{entry.i ? (
								<Tf2ItemTile
									figure={wornFigure(
										catalog,
										worn ?? { australium, defindex },
										team
									)}
									icon={names?.picture ?? wornEntry(worn ?? item, entry).i}
									look={look}
									name={name}
									paint={worn?.paint}
									slot={slotName}
									team={team}
									tone={worn && wornTone(worn)}
								/>
							) : (
								<Tf2NameTile name={name} />
							)}
						</button>
					);
				})}
				{list.matching === 0 ? (
					<div className="col-span-full">
						<NoMatch onClear={list.clear} />
					</div>
				) : null}
			</div>
			{list.left > 0 ? (
				<Button
					className="mt-2 w-full"
					onClick={list.showMore}
					variant="secondary"
				>
					Show more ({formatNumber(list.left)} left)
				</Button>
			) : null}
		</section>
	);
}

/** Marks the picked item, for the Favourites filter. */
function FavouriteButton({ marks, pick }: { marks: PickMarks; pick: KitItem }) {
	const key = itemKey(pick);
	const on = marks.favourites.includes(key);
	return (
		<Button
			onClick={() => setFavourite(key, !on)}
			size="sm"
			type="button"
			variant="ghost"
		>
			<StarIcon
				className={on ? "fill-current" : undefined}
				data-icon="inline-start"
			/>
			{on ? "Remove from favourites" : "Add to favourites"}
		</Button>
	);
}
