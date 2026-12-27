// What a litter of two pets can give, before it is paid (#2017). The numbers
// come from GET /api/pets/breeding/odds, which reads the rules the roll uses.
// The species stand in the picture above it (./young-place).
import type { PetBreedingOddsResponse } from "@hype/contracts/pets/breeding-api";
import type { ReactNode } from "react";

import { formatChance } from "@/components/inventory/chest-contents";
import { formatCreditsFull } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";

function Chance({ children, pct }: { children: ReactNode; pct: number }) {
	return (
		<li className="flex items-center gap-2 px-3 py-1 text-sm">
			<span className="min-w-0 flex-1 break-words">{children}</span>
			<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
				{formatChance(pct)}
			</span>
		</li>
	);
}

function Chances({ children, title }: { children: ReactNode; title: string }) {
	return (
		<div className="min-w-0 space-y-1.5">
			<h3 className="font-medium text-muted-foreground text-xs">{title}</h3>
			<ul className="rounded-lg bg-muted py-1.5">{children}</ul>
		</div>
	);
}

export function BreedingOdds({ odds }: { odds: PetBreedingOddsResponse }) {
	return (
		<div className="space-y-2">
			<div className="grid grid-cols-2 gap-2 sm:gap-3">
				<Chances title="Chance of each rarity">
					{odds.rarities.map(({ chancePct, rarity }) => (
						<Chance key={rarity} pct={chancePct}>
							<span style={{ color: qualityTextColor(rarity) }}>{rarity}</span>
						</Chance>
					))}
				</Chances>
				<Chances title="It can also have">
					<Chance pct={odds.unusualPct}>
						<span className="text-[#8650AC] dark:text-[#C9A7E0]">
							An Unusual effect
						</span>
					</Chance>
					<Chance pct={odds.mutationPct}>A mutation, for each trait</Chance>
				</Chances>
			</div>
			<p className="max-w-prose text-muted-foreground text-xs">
				Every trait of the young comes from one of its parents. A mutation is a
				trait that neither of them has. Its gender is a coin toss.
			</p>
		</div>
	);
}

function Term({ children, name }: { children: ReactNode; name: string }) {
	return (
		<div className="flex gap-3 py-1.5 text-sm">
			<dt className="w-28 shrink-0 text-muted-foreground">{name}</dt>
			<dd className="min-w-0 break-words font-medium tabular-nums">
				{children}
			</dd>
		</div>
	);
}

/** "Rex 4 days", or that it was its last litter. */
const restText = (name: string, days: number | null): string =>
	days === null ? `${name} has its last litter` : `${name} ${days} days`;

/** All the player agrees to, over the button that pays. */
export function BreedingTerms({
	names,
	odds,
}: {
	/** What the two parents are called, in the order they were asked. */
	names: readonly string[];
	odds: PetBreedingOddsResponse;
}) {
	return (
		<dl>
			<Term name="Price">{formatCreditsFull(odds.price)}</Term>
			<Term name="The egg hatches">After {odds.hours / 24} days</Term>
			<Term name="They rest">
				{names
					.map((name, at) => restText(name, odds.restDays[at] ?? null))
					.join(", ")}
			</Term>
		</dl>
	);
}
