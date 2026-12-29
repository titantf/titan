import {
	WEAPONDEX_PATH,
	type WeaponDexPage,
	type WeaponRobotsResponse,
} from "@hype/contracts/weapons/dex";

import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { BackLink } from "@/components/site/back-link";

import { OwnWeapons } from "./own-weapons";
import { RandomPanel } from "./random-panel";
import type { RobotFilters } from "./robot-filters";
import { RobotsList } from "./robots-list";
import { SalePanel } from "./sale-panel";
import { WaysPanel } from "./ways-panel";
import { WeaponFacts } from "./weapon-facts";
import { WeaponStage } from "./weapon-stage";
import { ROBOTS_ID } from "./weapon-ways";

/** The robots come last: their list goes on as the page is scrolled. */
function RobotsPanel({
	filters,
	robots,
	weapon,
}: {
	filters: RobotFilters;
	robots: WeaponRobotsResponse | null;
	weapon: WeaponDexPage;
}) {
	const canDrop = weapon.mvm.length > 0;
	return (
		<section
			aria-labelledby={`${ROBOTS_ID}-title`}
			className={`${PANEL} scroll-mt-20`}
			id={ROBOTS_ID}
		>
			<h2 className={PANEL_TITLE} id={`${ROBOTS_ID}-title`}>
				Robots that carry it
			</h2>
			{weapon.robots ? (
				<>
					<p className="mt-3 text-muted-foreground text-sm">
						{canDrop
							? "A robot drops only the weapon it fights with. The chances here are for a normal game."
							: "None of these robots drops it."}
					</p>
					<RobotsList
						first={robots}
						initialFilters={filters}
						key={weapon.slug}
						slug={weapon.slug}
					/>
				</>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					No robot of the missions in play carries it.
				</p>
			)}
		</section>
	);
}

/**
 * The page of one weapon (#4586): the weapon in 3D, its stats, every way to
 * get it, what is for sale, the viewer's own copies and the robots with it.
 */
export function WeaponView({
	filters,
	robots,
	weapon,
}: {
	filters: RobotFilters;
	/** The first page of its robots; null when it could not be read. */
	robots: WeaponRobotsResponse | null;
	weapon: WeaponDexPage;
}) {
	const { forSale, id, name, obtainable, places, random, slug } = weapon;
	return (
		<article className="space-y-6">
			<BackLink href={WEAPONDEX_PATH}>Weapondex</BackLink>
			<div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
				<WeaponStage id={id} key={id} name={name} places={places} />
				<WeaponFacts weapon={weapon} />
			</div>
			{obtainable ? (
				<>
					<OwnWeapons name={name} slug={slug} />
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						<div className="min-w-0">
							<WaysPanel weapon={weapon} />
						</div>
						<div className="min-w-0 space-y-4">
							{random ? <RandomPanel random={random} /> : null}
							<SalePanel sales={forSale} />
						</div>
					</div>
				</>
			) : null}
			<RobotsPanel filters={filters} robots={robots} weapon={weapon} />
		</article>
	);
}
