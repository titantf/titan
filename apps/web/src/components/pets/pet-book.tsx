"use client";

// The pet book of a player (#2592): every kind of pet, with the ones they have
// had filled in. The viewer's own is part of the Petdex (#3608). The numbers
// come from GET /api/pets/book/:user.
import type { PetBookResponse } from "@hype/contracts/pets/api";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { BookOpenIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { BookTabTop, NoBook } from "@/components/inventory/book-top";
import {
	completionPercent,
	formatPercent,
	percentTone,
} from "@/components/inventory/constants";
import { ItemGridSkeleton } from "@/components/items/item-tile";
import { PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { HiddenTab } from "@/components/social/hidden-tab";
import { collectionHref } from "@/config/collection-views";
import { ApiError } from "@/lib/api-client";

import { BookMarks, BookPart, foundIn } from "./petdex/book-marks";
import { SPECIES_GRID, SpeciesCard } from "./petdex/species-card";
import { usePetBook } from "./petdex/use-pet-book";

/** Every part of the book. */
export function PetBookParts({ book }: { book: PetBookResponse }) {
	const { species } = book;
	return (
		<div className="space-y-3">
			<BookMarks book={book} />
			<BookPart count={foundIn(species)} title="Species" total={species.length}>
				{/* Beside a profile's column even five are too thin for the longest name in a wide font. */}
				<ul className={cn(SPECIES_GRID, "xl:grid-cols-4")}>
					{species.map((entry) => (
						<li className="flex" key={entry.id}>
							<SpeciesCard id={entry.id} mine={entry} name={entry.name} />
						</li>
					))}
				</ul>
			</BookPart>
		</div>
	);
}

const ABOUT =
	"Every species there is. A pet that was sold or traded away still counts.";

/** The pet book of one player; "me" is whoever looks. */
export function PetBook({
	user,
	views = null,
}: {
	user: string;
	/**
	 * On a profile's Collection tab: the switch between the book, the checklist
	 * and the pets. It stands in for the page's title and links.
	 */
	views?: ReactNode;
}) {
	const query = usePetBook(user);
	const error = query.error instanceof ApiError ? query.error : null;
	if (error?.status === 403 || error?.status === 404) {
		return views ? (
			<HiddenTab message={error.message} />
		) : (
			<NoBook message={error.message} status={error.status} />
		);
	}
	const { data } = query;
	// A refresh that failed keeps the book on screen.
	if (query.error && !data) {
		return (
			<div className="space-y-3">
				{views ?? <PageHeader description={ABOUT} title="Pet Book" />}
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load this pet book"
				/>
			</div>
		);
	}
	if (!data) {
		return (
			<div className="space-y-3">
				{views ?? <Skeleton className="h-8 w-72" />}
				<ItemGridSkeleton count={30} fill label="Loading the pet book" />
			</div>
		);
	}
	const { owner, species } = data;
	const percent = completionPercent(foundIn(species), species.length);
	if (views) {
		return (
			<div className="space-y-3">
				<BookTabTop about={ABOUT} percent={percent}>
					{views}
				</BookTabTop>
				<PetBookParts book={data} />
			</div>
		);
	}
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
				description={ABOUT}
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
