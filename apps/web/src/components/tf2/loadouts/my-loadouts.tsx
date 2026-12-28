"use client";

// My loadouts of one class: the ones the viewer made, then the ones they saved
// from other players. A list with nothing in it is not drawn. While either
// list loads, Skullet draws the viewer's own cards unseen and shows their
// skeleton.

import type { TfClass } from "@hype/tf-stage";
import type { ReactNode } from "react";

import { firstLoadError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";

import { LoadoutCard } from "./loadout-card";
import {
	LoadoutGrid,
	type LoadoutListQuery,
	LoadoutWall,
} from "./loadout-grid";
import {
	type LoadoutSummary,
	pageItems,
	useMyLoadouts,
	useSavedLoadouts,
} from "./loadout-queries";
import { MyLoadoutCard } from "./my-loadout-card";

const MADE_TITLE = "Made by you";

function ShelfTitle({ children }: { children: string }) {
	return (
		<h2 className="font-display font-extrabold text-xl uppercase leading-none">
			{children}
		</h2>
	);
}

function Shelf({
	card,
	errorTitle,
	query,
	rows,
	title,
}: {
	card: (row: LoadoutSummary) => ReactNode;
	errorTitle: string;
	query: LoadoutListQuery;
	rows: readonly LoadoutSummary[];
	title: string;
}) {
	if (!firstLoadError(query) && rows.length === 0) {
		return null;
	}
	return (
		<section aria-label={title} className="space-y-3">
			<ShelfTitle>{title}</ShelfTitle>
			<LoadoutGrid
				card={card}
				empty={null}
				errorTitle={errorTitle}
				query={query}
				rows={rows}
			/>
		</section>
	);
}

export function MyLoadouts({
	backTo,
	cls,
	empty,
	wearFor,
}: {
	/** Where Steam sign-in returns to. */
	backTo: string;
	cls: TfClass;
	/** Shown when both lists have nothing. */
	empty: ReactNode;
	/** The button that puts a loadout on. */
	wearFor: (row: LoadoutSummary) => ReactNode;
}) {
	const { data: me } = useMe();
	const mine = useMyLoadouts(cls);
	const saved = useSavedLoadouts(true, cls);
	const made = pageItems(mine.data);
	const kept = pageItems(saved.data);

	if (mine.isPending || saved.isPending) {
		return (
			<LoadoutWall
				card={(row) => <MyLoadoutCard row={row} wear={wearFor(row)} />}
				count={4}
				heading={<ShelfTitle>{MADE_TITLE}</ShelfTitle>}
				query={null}
				rows={null}
			/>
		);
	}
	const failed = Boolean(mine.error || saved.error);
	if (!failed && made.length === 0 && kept.length === 0) {
		return empty;
	}
	return (
		<div className="space-y-8">
			<Shelf
				card={(row) => <MyLoadoutCard row={row} wear={wearFor(row)} />}
				errorTitle="Couldn't load your loadouts"
				query={mine}
				rows={made}
				title={MADE_TITLE}
			/>
			<Shelf
				card={(row) => (
					<LoadoutCard
						backTo={backTo}
						row={row}
						saved
						viewerId={me?.user.id}
						wear={wearFor(row)}
					/>
				)}
				errorTitle="Couldn't load your saved loadouts"
				query={saved}
				rows={kept}
				title="Saved"
			/>
		</div>
	);
}
