"use client";

// The parts of a pet book (#2592): how much of each is filled in, and its
// rarities, colours and Unusual effects. The pet book of a player and the
// viewer's own progress on the Petdex (#3608) show the same ones.
import type { PetBookResponse } from "@hype/contracts/pets/api";
import { petColourName } from "@hype/contracts/pets/words";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
	completionPercent,
	percentTone,
} from "@/components/inventory/constants";
import { formatNumber } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";

export const foundIn = (entries: readonly { found: boolean }[]): number =>
	entries.filter(({ found }) => found).length;

/** One part of the book, with how much of it is filled in. */
export function BookPart({
	children,
	count,
	title,
	total,
}: {
	children: ReactNode;
	count: number;
	title: string;
	total: number;
}) {
	return (
		<section className="space-y-3 rounded-lg bg-tint p-3">
			<div className="flex items-baseline justify-between gap-3">
				<h2 className="font-medium text-sm">{title}</h2>
				<span
					className={cn(
						"font-mono text-xs tabular-nums",
						percentTone(completionPercent(count, total))
					)}
				>
					{formatNumber(count)}/{formatNumber(total)}
				</span>
			</div>
			{children}
		</section>
	);
}

/** A rarity or a colour: its name with a tick, or an empty place. */
function Mark({
	children,
	found,
	icon,
}: {
	children: ReactNode;
	found: boolean;
	icon?: ReactNode;
}) {
	return (
		<li
			className={cn(
				"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
				found ? "bg-background" : "border-dashed text-muted-foreground"
			)}
		>
			{icon}
			{children}
			{found ? <CheckIcon aria-hidden className="size-3 text-success" /> : null}
			<span className="sr-only">{found ? "found" : "not found yet"}</span>
		</li>
	);
}

/** Every part of the book but the species. */
export function BookMarks({
	book,
}: {
	book: Pick<PetBookResponse, "colours" | "rarities" | "unusual">;
}) {
	const { colours, rarities, unusual } = book;
	return (
		<div className="grid gap-3 lg:grid-cols-3">
			<BookPart
				count={foundIn(rarities)}
				title="Rarities"
				total={rarities.length}
			>
				<ul className="flex flex-wrap gap-1.5">
					{rarities.map(({ found, rarity }) => (
						<Mark found={found} key={rarity}>
							<span
								style={found ? { color: qualityTextColor(rarity) } : undefined}
							>
								{rarity}
							</span>
						</Mark>
					))}
				</ul>
			</BookPart>
			<BookPart count={foundIn(colours)} title="Colours" total={colours.length}>
				<ul className="flex flex-wrap gap-1.5">
					{colours.map(({ colour, found }) => (
						<Mark
							found={found}
							icon={
								<span
									aria-hidden="true"
									className="size-3 rounded-full shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_30%,transparent)]"
									// Not found is a faint fill; the edge stays, or white is
									// gone on a light card.
									style={{ backgroundColor: `#${colour}${found ? "" : "66"}` }}
								/>
							}
							key={colour}
						>
							{petColourName(colour)}
						</Mark>
					))}
				</ul>
			</BookPart>
			<BookPart
				count={unusual.found.length}
				title="Unusual effects"
				total={unusual.total}
			>
				{unusual.found.length > 0 ? (
					<ul className="flex flex-wrap gap-1.5">
						{unusual.found.map(({ id, name }) => (
							<Mark found key={id}>
								{name}
							</Mark>
						))}
					</ul>
				) : (
					<p className="text-muted-foreground text-xs">
						None yet. Any pet egg can give an Unusual pet.
					</p>
				)}
			</BookPart>
		</div>
	);
}
