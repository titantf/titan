"use client";

import { Input } from "@hype/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon, StarIcon, XIcon } from "lucide-react";

import { type Filters, type Kind, SORTS, type SortKey } from "./browser-model";
import { Chip } from "./chip";

/**
 * Search, kind tabs, two switches and the order of the server list. Signed
 * in, Favourites leads the tabs: it narrows the list to the player's
 * favourites, with whatever else is picked.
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
	onChange: (patch: Partial<Filters>) => void;
}) {
	return (
		<div className="space-y-2.5">
			<div className="flex flex-wrap items-center gap-2">
				<div className="relative min-w-52 flex-1 md:max-w-sm">
					<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						aria-label="Search servers"
						className="pr-8 pl-8"
						onChange={(e) => onChange({ query: e.target.value })}
						placeholder="Search a gamemode, map or place"
						type="search"
						value={filters.query}
					/>
					{filters.query ? (
						<button
							aria-label="Clear search"
							className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-tint-strong hover:text-foreground"
							onClick={() => onChange({ query: "" })}
							type="button"
						>
							<XIcon className="size-3.5" />
						</button>
					) : null}
				</div>
				<div className="flex items-center gap-2 md:ml-auto">
					<Chip
						onPress={() => onChange({ hasPlayers: !filters.hasPlayers })}
						pressed={filters.hasPlayers}
					>
						Has players
					</Chip>
					<Chip
						onPress={() => onChange({ hasRoom: !filters.hasRoom })}
						pressed={filters.hasRoom}
					>
						Has room
					</Chip>
					<Select
						onValueChange={(v) => onChange({ sort: v as SortKey })}
						value={filters.sort}
					>
						<SelectTrigger aria-label="Order" className="rounded-full pl-3">
							<SelectValue>
								{(v: SortKey) => SORTS.find((s) => s.key === v)?.label}
							</SelectValue>
						</SelectTrigger>
						<SelectContent align="end">
							{SORTS.map((s) => (
								<SelectItem key={s.key} value={s.key}>
									{s.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			</div>
			{kinds.length > 0 || favorites !== null ? (
				<fieldset
					aria-label="Which servers"
					className={cn(
						"-mx-4 flex min-w-0 gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]",
						"md:mx-0 md:flex-wrap md:px-0"
					)}
				>
					{favorites === null ? null : (
						<>
							<Chip
								onPress={() => onChange({ favorites: !filters.favorites })}
								pressed={filters.favorites}
							>
								<StarIcon aria-hidden="true" className="size-3.5" />
								Favourites
								<span className="text-xs tabular-nums opacity-60">
									{favorites}
								</span>
							</Chip>
							<span
								aria-hidden="true"
								className="mx-0.5 my-1.5 w-px shrink-0 bg-border"
							/>
						</>
					)}
					<Chip
						onPress={() => onChange({ favorites: false, kind: "" })}
						pressed={filters.kind === "" && !filters.favorites}
					>
						All
						<span className="text-xs tabular-nums opacity-60">{total}</span>
					</Chip>
					{kinds.map((k) => (
						<Chip
							key={k.key}
							onPress={() =>
								onChange({ kind: filters.kind === k.key ? "" : k.key })
							}
							pressed={filters.kind === k.key}
						>
							{k.label}
							<span className="text-xs tabular-nums opacity-60">{k.count}</span>
						</Chip>
					))}
				</fieldset>
			) : null}
		</div>
	);
}
