/** The campaign of this December: what its contracts ask and pay. */
import { sleighHatFor } from "@hype/contracts/flair-sleigh";
import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";

import { HatArt } from "@/components/flair/hat-art";

export function SleighRewards({ year }: { year: number }) {
	const hat = sleighHatFor(year);
	return hat ? (
		<section
			aria-labelledby="sleigh-rewards-title"
			className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-tint p-4"
		>
			<span aria-hidden className="sleigh-cap w-20 shrink-0">
				<HatArt id={hat} />
			</span>
			<div className="min-w-0 flex-1 basis-60 space-y-1">
				<h2
					className="font-display font-extrabold text-xl uppercase leading-none"
					id="sleigh-rewards-title"
				>
					Earn the Sleigh Pilot Cap {year}
				</h2>
				<p className="text-pretty text-muted-foreground text-sm">
					Finish the three December contracts in this game. The cap has the year
					on it and never comes back.
				</p>
			</div>
			<Link
				className={buttonVariants({ variant: "outline" })}
				href="/contracts/campaign"
			>
				See the contracts
			</Link>
		</section>
	) : null;
}
