import {
	type WeaponDexCard,
	weaponDexNumber,
	weaponPagePath,
} from "@hype/contracts/weapons/dex";
import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { WeaponPicture } from "@/components/weapons/weapon-picture";
import { countLabel } from "@/lib/format";

import { placeLines, SOURCE_NAMES } from "./dex-list";

/** Where it is from, or that nobody can get it. */
const fromLine = ({ obtainable, sources }: WeaponDexCard): string =>
	obtainable
		? sources.map((source) => SOURCE_NAMES[source]).join(", ")
		: "Not obtainable";

/** One weapon of the Weapondex (#4586), a link to its page. */
export function WeaponCard({
	found,
	weapon,
}: {
	/** The viewer has had it; left out while that is not known. */
	found?: boolean | undefined;
	weapon: WeaponDexCard;
}) {
	const { id, name, places, robots } = weapon;
	return (
		<Link
			className="group relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={weaponPagePath({ name }) as Route}
			prefetch={false}
		>
			<span
				aria-hidden="true"
				className="relative flex aspect-square items-center justify-center p-3"
			>
				<WeaponPicture className="size-full" id={id} name={name} />
				{found ? (
					<span className="absolute top-4.5 left-4.5 inline-flex h-5 items-center gap-1 rounded-full bg-background/90 px-1.5 font-semibold text-[11px] text-foreground leading-none">
						<CheckIcon className="size-3" />
						Found
					</span>
				) : null}
			</span>
			<span className="flex flex-1 flex-col gap-0.5 px-3 pb-3">
				<span className="font-mono text-[11px] text-muted-foreground tabular-nums">
					{weaponDexNumber(id)}
				</span>
				<span className="wrap-anywhere font-semibold text-sm leading-snug">
					{name}
				</span>
				{found ? <span className="sr-only">Found</span> : null}
				{placeLines(places).map((line) => (
					<span className="text-muted-foreground text-xs" key={line}>
						{line}
					</span>
				))}
				<span className="mt-auto flex flex-col gap-0.5 pt-1.5 text-xs">
					<span>{fromLine(weapon)}</span>
					{robots ? (
						<span className="text-muted-foreground">
							In {countLabel(robots.missions, "mission")}
						</span>
					) : null}
				</span>
			</span>
		</Link>
	);
}
