"use client";

import type { PetDexMineResponse } from "@hype/contracts/pets/dex";
import { petSlug } from "@hype/contracts/pets/picture";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { ItemTile } from "@/components/items/item-tile";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { PetTrips } from "../expeditions/pet-trips";
import { PETS_KEY, useAwayPets } from "../pet-api";
import { choiceOf, nameOf } from "../pet-choice";
import { PetStatBars } from "../pet-stat-bars";

/** The pets of one species at home, and how many are somewhere else (#5941). */
export function OwnPetsPanel({
	name,
	onRetry,
	out,
	pets,
	total,
}: PetDexMineResponse & {
	name: string;
	/** Reads the pets that are away again, for when `out` is null. */
	onRetry?: () => void;
	/** How many are away; null when that could not be read. */
	out: number | null;
}) {
	return (
		<section aria-labelledby="species-own" className={PANEL}>
			<h2 className={PANEL_TITLE} id="species-own">
				Your pets
			</h2>
			{pets.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					You have no {name} {out === 0 ? "" : "at home "}now.
				</p>
			) : (
				<ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
					{pets.map((pet) => (
						<li key={pet.id}>
							<Link
								className="flex flex-col gap-1.5 rounded-lg p-1.5 transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								href={`/inventory/me?inspect=${pet.id}` as Route}
								prefetch={false}
							>
								<ItemTile
									beside="name"
									item={choiceOf(pet)}
									size="fill"
									tooltip={false}
								/>
								<span className="wrap-anywhere text-xs leading-snug">
									{nameOf(pet)}
									<span className="block text-muted-foreground">
										{pet.rarity}, level {pet.level}
									</span>
								</span>
							</Link>
							<PetStatBars
								className="px-1.5 pb-1.5"
								compact
								stats={pet.stats}
							/>
						</li>
					))}
				</ul>
			)}
			{total > pets.length ? (
				<p className="mt-3 text-muted-foreground text-xs">
					The {pets.length} with the highest level, of{" "}
					{countLabel(total, "pet")}.
				</p>
			) : null}
			{out === null ? (
				<div className="mt-3 flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
					<p>
						The pets on an expedition, in a stadium or for sale could not be
						loaded.
					</p>
					<Button onClick={onRetry} size="sm" variant="outline">
						Retry
					</Button>
				</div>
			) : null}
			{out ? (
				<p className="mt-3 text-muted-foreground text-sm">
					{countLabel(out, "pet")} {out === 1 ? "is" : "are"} on an expedition,
					in a stadium or for sale.{" "}
					<Link className="underline underline-offset-2" href="/pets/mine">
						See My pets
					</Link>
				</p>
			) : null}
		</section>
	);
}

function OwnPets({ name }: { name: string }) {
	const slug = petSlug(name);
	const home = useQuery({
		queryFn: () => api.get<PetDexMineResponse>(`/api/pets/dex/${slug}/mine`),
		queryKey: [...PETS_KEY, "dex", slug],
	});
	const away = useAwayPets();
	if (home.error && !home.data) {
		return (
			<section aria-labelledby="species-own" className={PANEL}>
				<h2 className={PANEL_TITLE} id="species-own">
					Your pets
				</h2>
				<QueryError
					className="mt-3 bg-tint"
					error={home.error}
					onRetry={() => home.refetch()}
					title="Couldn't load your pets"
				/>
			</section>
		);
	}
	// Never "You have no ..." before it is known that none is away. When that
	// could not be read, the panel says so.
	if (!home.data || (home.data.total === 0 && away.isPending)) {
		return null;
	}
	const out = (away.data?.pets ?? []).filter(
		({ pet }) => petSlug(pet.speciesName) === slug
	).length;
	return (
		<OwnPetsPanel
			{...home.data}
			name={name}
			onRetry={() => away.refetch()}
			out={away.error && !away.data ? null : out}
		/>
	);
}

/**
 * The viewer's own pets of one species (#3608), on a trip or at home, each a link to it in their
 * inventory. Nothing for visitors, and nothing while they are being read; a
 * read that failed says so.
 */
export function OwnCopies({ name }: { name: string }) {
	const { data: me } = useMe();
	return me ? (
		<>
			<PetTrips species={name} />
			<OwnPets name={name} />
		</>
	) : null;
}
