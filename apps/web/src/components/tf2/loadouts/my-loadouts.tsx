"use client";

// My loadouts: the ones the viewer made, then the ones they saved from other
// players. A list with nothing in it is not drawn; with both empty the page
// is one line and the way to the builder. While either list loads, Skullet
// draws the viewer's own cards unseen and shows their skeleton.

import type { ReactNode } from "react";

import { useMe } from "@/hooks/use-me";

import { LoadoutCard } from "./loadout-card";
import type { LoadoutListQuery } from "./loadout-grid";
import { LoadoutGrid, LoadoutWall, NoLoadouts } from "./loadout-grid";
import type { LoadoutSummary } from "./loadout-queries";
import { pageItems, useMyLoadouts, useSavedLoadouts } from "./loadout-queries";
import { MINE_HREF } from "./loadout-views";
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
	if (!query.error && rows.length === 0) {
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

export function MyLoadouts() {
	const { data: me } = useMe();
	const mine = useMyLoadouts();
	const saved = useSavedLoadouts();
	const made = pageItems(mine.data);
	const kept = pageItems(saved.data);

	if (mine.isPending || saved.isPending) {
		return (
			<LoadoutWall
				card={(row) => <MyLoadoutCard row={row} />}
				count={4}
				heading={<ShelfTitle>{MADE_TITLE}</ShelfTitle>}
				query={null}
				rows={null}
			/>
		);
	}
	const failed = Boolean(mine.error || saved.error);
	if (!failed && made.length === 0 && kept.length === 0) {
		return <NoLoadouts title="No loadouts yet" />;
	}
	return (
		<div className="space-y-8">
			<Shelf
				card={(row) => <MyLoadoutCard row={row} />}
				errorTitle="Couldn't load your loadouts"
				query={mine}
				rows={made}
				title={MADE_TITLE}
			/>
			<Shelf
				card={(row) => (
					<LoadoutCard
						backTo={MINE_HREF}
						row={row}
						saved
						viewerId={me?.user.id}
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
