"use client";

import type { WeaponDexMineResponse } from "@hype/contracts/weapons/dex";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { ItemTile } from "@/components/items/item-tile";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { TIER_NAMES } from "../weapondex/dex-list";
import { weaponApi } from "./robot-filters";

/**
 * The viewer's own copies of one weapon (#4586), each a link to it in their
 * inventory. Nothing for visitors, and nothing while they are being read.
 */
export function OwnWeapons({ name, slug }: { name: string; slug: string }) {
	const { data: me } = useMe();
	const { data } = useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<WeaponDexMineResponse>(`${weaponApi(slug)}/mine`),
		queryKey: ["weapons", "dex", slug, "mine"],
	});
	if (!(me && data)) {
		return null;
	}
	const { total, weapons } = data;
	return (
		<section aria-labelledby="weapon-own" className={PANEL}>
			<h2 className={PANEL_TITLE} id="weapon-own">
				Your copies
			</h2>
			{weapons.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					You have no {name} now.
				</p>
			) : (
				<ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
					{weapons.map(({ id, image, rarity, serial, tier, title }) => (
						<li key={id}>
							<Link
								className="flex flex-col gap-1.5 rounded-lg p-1.5 transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								href={`/inventory/me?inspect=${id}` as Route}
								prefetch={false}
							>
								<ItemTile
									beside="name"
									item={{
										image,
										itemId: null,
										name: title,
										quality: rarity,
										serial,
									}}
									size="fill"
									tooltip={false}
								/>
								<span className="wrap-anywhere text-xs leading-snug">
									{title}
									<span className="block text-muted-foreground">
										{[rarity, tier && TIER_NAMES[tier]]
											.filter(Boolean)
											.join(", ")}
									</span>
								</span>
							</Link>
						</li>
					))}
				</ul>
			)}
			{total > weapons.length ? (
				<p className="mt-3 text-muted-foreground text-xs">
					The newest {weapons.length} of {countLabel(total, "copy", "copies")}.
				</p>
			) : null}
		</section>
	);
}
