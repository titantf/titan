import {
	type WeaponDexPage,
	type WeaponPlace,
	weaponDexNumber,
} from "@hype/contracts/weapons/dex";
import { Badge } from "@hype/ui/components/badge";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ClassIcon } from "@/components/core/class-icon";
import { docsUrl } from "@/components/core/docs-link";
import { Num } from "@/components/core/num";
import { StatLines } from "@/components/tf2/stat-lines";

import { SLOT_NAMES, TIER_NAMES } from "../weapondex/dex-list";

function Fact({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="flex items-center justify-between gap-3 py-2 text-sm">
			<dt className="shrink-0 text-muted-foreground">{label}</dt>
			<dd className="min-w-0 text-right font-medium tabular-nums">
				{children}
			</dd>
		</div>
	);
}

/** The classes of each slot: a shotgun is in two. */
function SlotFacts({ places }: { places: readonly WeaponPlace[] }) {
	return [...new Set(places.map(({ slot }) => slot))].map((slot) => (
		<Fact key={slot} label={SLOT_NAMES[slot]}>
			<span className="flex flex-wrap justify-end gap-1">
				{places
					.filter((place) => place.slot === slot)
					.map(({ cls }) => (
						<ClassIcon key={cls} named tfClass={cls} />
					))}
			</span>
		</Fact>
	));
}

/** Said first: where it comes from, or that nobody can get it. */
function sourceText({ mvm, obtainable, random }: WeaponDexPage): string | null {
	if (!obtainable) {
		return "Players can't get this weapon. Robots carry it, but none of them drops it, and finds and chests never give it.";
	}
	if (!random && mvm.length > 0) {
		return "Finds and chests never give this weapon. Only robots drop it.";
	}
	return null;
}

/** The name of the weapon, what it is and what it does in TF2. */
export function WeaponFacts({ weapon }: { weapon: WeaponDexPage }) {
	const { id, name, obtainable, places, robots, stats, tiers } = weapon;
	const source = sourceText(weapon);
	return (
		<div className="@container min-w-0 space-y-4">
			<div className="space-y-2">
				<div className="flex flex-wrap items-center gap-2">
					<Badge className="font-mono" variant="outline">
						{weaponDexNumber(id)}
					</Badge>
					{obtainable ? null : (
						<Badge variant="secondary">Not obtainable</Badge>
					)}
				</div>
				<h1 className="wrap-anywhere text-balance font-display font-extrabold text-[clamp(1.75rem,9.5cqi,2.5rem)] uppercase leading-[0.95]">
					{name}
				</h1>
			</div>
			{source ? (
				<p className="rounded-lg bg-tint px-3 py-2.5 text-sm">{source}</p>
			) : null}
			<dl className="divide-y divide-border">
				<SlotFacts places={places} />
				{tiers.length > 0 ? (
					<Fact label="Tiers">
						{tiers.map((tier) => TIER_NAMES[tier]).join(", ")}
					</Fact>
				) : null}
				{robots ? (
					<>
						<Fact label="Robots with it">
							<Num value={robots.robots} />
						</Fact>
						<Fact label="Missions">
							<Num value={robots.missions} />
						</Fact>
						<Fact label="Maps">
							<Num value={robots.maps} />
						</Fact>
					</>
				) : null}
			</dl>
			<section aria-labelledby="weapon-stats" className="space-y-2">
				<h2 className="font-semibold text-sm" id="weapon-stats">
					Stats in TF2
				</h2>
				{stats.length > 0 ? (
					<StatLines label={`Stats of the ${name}`} stats={stats} />
				) : (
					<p className="text-muted-foreground text-sm">
						TF2 lists no special stats for it.
					</p>
				)}
			</section>
			<Link
				className="relative inline-block text-muted-foreground text-xs underline underline-offset-2 after:absolute after:-inset-3 hover:text-foreground"
				href={docsUrl("servers/robot-weapons") as Route}
			>
				How weapon drops work
			</Link>
		</div>
	);
}
