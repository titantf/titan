"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { LayoutGridIcon, ListIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { Fragment } from "react";

import type { Place, Row } from "./browser-model";
import { Chip } from "./chip";
import { ServerCard } from "./server-card";
import { ServerShelf } from "./server-shelf";
import type { Shelf } from "./shelves-model";

/*
 * The globe sits under the first shelf and the dense list shows only in the
 * All servers view: both are chunks of their own, still drawn by the server.
 */
const ServerGlobe = dynamic(() =>
	import("./server-globe").then((m) => m.ServerGlobe)
);
const DenseList = dynamic(() =>
	import("./dense-list").then((m) => m.DenseList)
);

export type PickerView = "shelves" | "list";

/** Where "Change server" sends focus: the first card of the first shelf. */
export const PICKER_ID = "lobby-picker";

const VIEWS: readonly {
	icon: typeof ListIcon;
	key: PickerView;
	label: string;
}[] = [
	{ icon: LayoutGridIcon, key: "shelves", label: "Shelves" },
	{ icon: ListIcon, key: "list", label: "All servers" },
];

/**
 * Everything under the stage is the picker: the shelves of cover cards (the
 * globe band after the first one), or the dense list for players who know
 * what they want. Any card or list name puts that server on the stage.
 */
export function LobbyPicker({
	view,
	onView,
	shelves,
	listRows,
	places,
	place,
	onPlace,
	coverOf,
	favorites,
	signedIn,
	arrivals,
	onPick,
}: {
	view: PickerView;
	onView: (view: PickerView) => void;
	shelves: readonly Shelf[];
	/** Every server in scope, for the dense list. */
	listRows: readonly Row[];
	/** Server places for the globe (the region, not narrowed to a place). */
	places: readonly Place[];
	place: string;
	onPlace: (code: string | null) => void;
	coverOf: (row: Row) => string;
	favorites: ReadonlyMap<string, FavoriteServerDto>;
	signedIn: boolean;
	arrivals: ReadonlySet<string>;
	onPick: (row: Row) => void;
}) {
	const globe = (
		<ServerGlobe onPick={onPlace} picked={place || null} places={places} />
	);
	return (
		<div className="space-y-8" id={PICKER_ID}>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="font-display text-3xl leading-none font-extrabold uppercase">
					Pick a server
				</h2>
				<fieldset aria-label="Show servers as" className="flex gap-1.5">
					{VIEWS.map(({ icon: Icon, key, label }) => (
						<Chip key={key} onPress={() => onView(key)} pressed={view === key}>
							<Icon aria-hidden="true" className="size-4" />
							{label}
						</Chip>
					))}
				</fieldset>
			</div>

			{view === "list" ? (
				<>
					{globe}
					<DenseList onPick={onPick} rows={listRows} />
				</>
			) : null}
			{view === "shelves" && shelves.length === 0 ? (
				<Empty className="bg-card rounded-2xl">
					<EmptyHeader>
						<EmptyTitle>
							{place ? "Nothing up in this place" : "No server is up"}
						</EmptyTitle>
						<EmptyDescription>
							{place
								? "Every server here is down right now. Show every place to see the rest."
								: "The shelves fill as soon as a server starts. All servers lists the ones that are down."}
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent className="flex-row justify-center">
						{place ? (
							<Button onClick={() => onPlace(null)} size="sm" variant="outline">
								Show every place
							</Button>
						) : null}
						<Button onClick={() => onView("list")} size="sm" variant="outline">
							All servers
						</Button>
					</EmptyContent>
				</Empty>
			) : null}
			{view === "shelves"
				? shelves.map((shelf, i) => (
						<Fragment key={shelf.key}>
							<ServerShelf
								count={shelf.rows.length}
								id={`shelf-${shelf.key}`}
								note={shelf.note}
								title={shelf.title}
							>
								{shelf.rows.map((row) => (
									<li className="server-shelf-item" key={row.server.serverId}>
										<ServerCard
											arrived={arrivals.has(row.server.serverId)}
											cover={coverOf(row)}
											favorite={favorites.get(row.server.serverId) ?? null}
											onPick={onPick}
											row={row}
											signedIn={signedIn}
										/>
									</li>
								))}
							</ServerShelf>
							{i === 0 ? globe : null}
						</Fragment>
					))
				: null}
		</div>
	);
}
