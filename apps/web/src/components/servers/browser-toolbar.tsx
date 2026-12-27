"use client";

import { OptionSelect } from "@hype/ui/components/option-select";
import { StarIcon } from "lucide-react";

import { FilterChip } from "@/components/site/filter-chip";
import { PhoneFilters } from "@/components/site/phone-filters";
import { SearchField } from "@/components/site/search-field";

import { type Filters, type Kind, SORTS } from "./browser-model";

const SORT_OPTIONS = SORTS.map((s) => ({ label: s.label, value: s.key }));

type Change = (patch: Partial<Filters>) => void;

/** The two switches: has players and has room. */
function Switches({
	filters,
	onChange,
}: {
	filters: Filters;
	onChange: Change;
}) {
	return (
		<>
			<FilterChip
				onClick={() => onChange({ hasPlayers: !filters.hasPlayers })}
				pressed={filters.hasPlayers}
			>
				Has players
			</FilterChip>
			<FilterChip
				onClick={() => onChange({ hasRoom: !filters.hasRoom })}
				pressed={filters.hasRoom}
			>
				Has room
			</FilterChip>
		</>
	);
}

/** Favourites (signed in), All and the kind tabs. */
function WhichServers({
	filters,
	kinds,
	total,
	favorites,
	onChange,
}: {
	filters: Filters;
	kinds: readonly { count: number; key: Kind; label: string }[];
	total: number;
	favorites: number | null;
	onChange: Change;
}) {
	return (
		<fieldset
			aria-label="Which servers"
			className="flex min-w-0 flex-wrap gap-1.5"
		>
			{favorites === null ? null : (
				<>
					<FilterChip
						count={favorites}
						onClick={() => onChange({ favorites: !filters.favorites })}
						pressed={filters.favorites}
					>
						<StarIcon aria-hidden="true" className="size-3.5" />
						Favourites
					</FilterChip>
					<span
						aria-hidden="true"
						className="mx-0.5 my-1.5 w-px shrink-0 bg-border"
					/>
				</>
			)}
			<FilterChip
				count={total}
				onClick={() => onChange({ favorites: false, kind: "" })}
				pressed={filters.kind === "" && !filters.favorites}
			>
				All
			</FilterChip>
			{kinds.map((k) => (
				<FilterChip
					count={k.count}
					key={k.key}
					onClick={() =>
						onChange({ kind: filters.kind === k.key ? "" : k.key })
					}
					pressed={filters.kind === k.key}
				>
					{k.label}
				</FilterChip>
			))}
		</fieldset>
	);
}

/**
 * Search, kind tabs, two switches and the order of the server list. Signed
 * in, Favourites leads the tabs: it narrows the list to the player's
 * favourites, with whatever else is picked. On a phone the switches and the
 * tabs open from a Filters button in the shared sheet from the bottom; the
 * search and the order stay in the row.
 */
export function BrowserToolbar({
	filters,
	kinds,
	total,
	favorites,
	onChange,
}: {
	filters: Filters;
	kinds: readonly { count: number; key: Kind; label: string }[];
	/** Servers the other filters leave, the count on "All" (Favourites aside). */
	total: number;
	/** Favourites up that the other filters leave; null hides the filter (signed out). */
	favorites: number | null;
	onChange: Change;
}) {
	const hasTabs = kinds.length > 0 || favorites !== null;
	const active =
		(filters.hasPlayers ? 1 : 0) +
		(filters.hasRoom ? 1 : 0) +
		(filters.favorites ? 1 : 0) +
		(filters.kind ? 1 : 0);
	const tabs = { favorites, filters, kinds, onChange, total };
	return (
		<div className="space-y-2.5">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					className="min-w-52 flex-1 md:max-w-sm"
					label="Search servers"
					onChange={(query) => onChange({ query })}
					placeholder="Search a gamemode, map or place"
					value={filters.query}
				/>
				<div className="flex items-center gap-2 md:ml-auto">
					<PhoneFilters
						active={active}
						className="md:hidden"
						onClear={() =>
							onChange({
								favorites: false,
								hasPlayers: false,
								hasRoom: false,
								kind: "",
							})
						}
						showLabel="Show servers"
					>
						<div className="flex flex-wrap gap-1.5">
							<Switches filters={filters} onChange={onChange} />
						</div>
						{hasTabs ? <WhichServers {...tabs} /> : null}
					</PhoneFilters>
					<div className="hidden items-center gap-2 md:flex">
						<Switches filters={filters} onChange={onChange} />
					</div>
					<OptionSelect
						aria-label="Order"
						onValueChange={(v) => onChange({ sort: v })}
						options={SORT_OPTIONS}
						value={filters.sort}
					/>
				</div>
			</div>
			{hasTabs ? (
				<div className="hidden md:block">
					<WhichServers {...tabs} />
				</div>
			) : null}
		</div>
	);
}
