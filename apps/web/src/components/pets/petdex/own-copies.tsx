"use client";

import type { PetDexMineResponse } from "@hype/contracts/pets/dex";
import { petSlug } from "@hype/contracts/pets/picture";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { ItemTile } from "@/components/items/item-tile";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { PETS_KEY } from "../pet-api";
import { choiceOf, nameOf } from "../pet-choice";

/**
 * The viewer's own pets of one species (#3608), each a link to it in their
 * inventory. Nothing for visitors, and nothing while they are being read.
 */
export function OwnCopies({ name }: { name: string }) {
	const { data: me } = useMe();
	const slug = petSlug(name);
	const { data } = useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<PetDexMineResponse>(`/api/pets/dex/${slug}/mine`),
		queryKey: [...PETS_KEY, "dex", slug],
	});
	if (!(me && data)) {
		return null;
	}
	const { pets, total } = data;
	return (
		<section aria-labelledby="species-own" className={PANEL}>
			<h2 className={PANEL_TITLE} id="species-own">
				Your pets
			</h2>
			{pets.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					You have no {name} now.
				</p>
			) : (
				<ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
					{pets.map((pet) => (
						<li key={pet.id}>
							<Link
								className="flex flex-col gap-1.5 rounded-lg p-1.5 transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								href={`/inventory?item=${pet.id}` as Route}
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
		</section>
	);
}
