"use client";

// The pet book (#2592): every kind of pet, with the ones the player has had
// filled in. The numbers come from GET /api/pets/book/:user.
import type { PetBookResponse } from "@hype/contracts/pets/api";
import { petPicture } from "@hype/contracts/pets/picture";
import { petColourName } from "@hype/contracts/pets/words";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { BookOpenIcon, CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { NoBook } from "@/components/inventory/collection-book";
import {
	completionPercent,
	formatPercent,
	percentTone,
} from "@/components/inventory/constants";
import {
	ItemGrid,
	ItemGridSkeleton,
	ItemTile,
} from "@/components/items/item-tile";
import { PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { collectionHref } from "@/config/collection-views";
import { ApiError, api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";

import { PETS_KEY } from "./pet-api";

type Species = PetBookResponse["species"][number];

const foundIn = (entries: readonly { found: boolean }[]): number =>
	entries.filter(({ found }) => found).length;

/** One part of the book, with how much of it is filled in. */
function BookPart({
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

/** What a screen reader and the line below the tile say of a species. */
const speciesNote = ({ found, now }: Species): string => {
	if (!found) {
		return "not found yet";
	}
	return now > 0 ? "found" : "found before, not in the inventory now";
};

function SpeciesTile({ species }: { species: Species }) {
	const { found, name, now } = species;
	return (
		<div className="w-20">
			<ItemTile
				count={now}
				item={{ image: petPicture(species), itemId: null, name }}
				missing={!found}
				note={speciesNote(species)}
				past={found && now === 0}
				preview={false}
				tooltip={false}
			/>
			<p
				aria-hidden="true"
				className={cn(
					"mt-1 break-words text-center text-xs leading-tight",
					!found && "text-muted-foreground"
				)}
			>
				{name}
			</p>
		</div>
	);
}

/** Every part of the book. */
export function PetBookParts({ book }: { book: PetBookResponse }) {
	const { colours, rarities, species, unusual } = book;
	return (
		<div className="space-y-3">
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
									style={
										found ? { color: qualityTextColor(rarity) } : undefined
									}
								>
									{rarity}
								</span>
							</Mark>
						))}
					</ul>
				</BookPart>
				<BookPart
					count={foundIn(colours)}
					title="Colours"
					total={colours.length}
				>
					<ul className="flex flex-wrap gap-1.5">
						{colours.map(({ colour, found }) => (
							<Mark
								found={found}
								icon={
									<span
										aria-hidden="true"
										className={cn(
											"size-3 rounded-full border",
											!found && "opacity-40"
										)}
										style={{ backgroundColor: `#${colour}` }}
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
			<BookPart count={foundIn(species)} title="Species" total={species.length}>
				<ItemGrid>
					{species.map((entry) => (
						<SpeciesTile key={entry.id} species={entry} />
					))}
				</ItemGrid>
			</BookPart>
		</div>
	);
}

/** The pet book of one player; "me" is whoever looks. */
export function PetBook({ user }: { user: string }) {
	const query = useQuery({
		queryFn: () =>
			api.get<PetBookResponse>(`/api/pets/book/${encodeURIComponent(user)}`),
		queryKey: [...PETS_KEY, "book", user],
	});
	const error = query.error instanceof ApiError ? query.error : null;
	if (error?.status === 403 || error?.status === 404) {
		return <NoBook message={error.message} status={error.status} />;
	}
	if (query.error) {
		return (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load this pet book"
			/>
		);
	}
	const { data } = query;
	if (!data) {
		return (
			<div className="space-y-3">
				<Skeleton className="h-8 w-72" />
				<ItemGridSkeleton count={30} label="Loading the pet book" />
			</div>
		);
	}
	const { owner, species } = data;
	const percent = completionPercent(foundIn(species), species.length);
	return (
		<>
			<PageHeader
				actions={
					<Button
						nativeButton={false}
						render={
							<Link
								href={
									collectionHref(
										"book",
										user === "me" ? undefined : owner.steamId
									) as Route
								}
							/>
						}
						size="sm"
						variant="outline"
					>
						<BookOpenIcon />
						Collection Book
					</Button>
				}
				description="Every species there is. A pet that was sold or traded away still counts."
				title={
					<>
						{owner.name}'s Pet Book{" "}
						<span className={cn("font-mono", percentTone(percent))}>
							({formatPercent(percent)})
						</span>
					</>
				}
			/>
			<PetBookParts book={data} />
		</>
	);
}
