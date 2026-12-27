"use client";

import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import type { PetNoPair, PetNotReady } from "@hype/contracts/pets/breeding";
import { petGenderText } from "@hype/contracts/pets/gender";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PawPrintIcon } from "lucide-react";
import Link from "next/link";

import { ItemTile } from "@/components/items/item-tile";
import { qualityTextColor } from "@/lib/name-color";

import { useFeedPet } from "../pet-api";
import { choiceOf, nameOf } from "../pet-choice";
import { whyNot } from "./breeding-words";
import { mealFor } from "./meal-for";
import { SumPlace } from "./pair-sum";

/** Gives a hungry pet what it needs, right where it says so. */
function FeedButton({
	foods,
	own,
}: {
	foods: readonly PetFoodStock[];
	own: OwnPet;
}) {
	const feed = useFeedPet(own.id);
	const meal = mealFor(foods, own);
	const look = "h-auto min-h-8 w-full whitespace-normal px-1.5 py-1";
	return meal ? (
		<Button
			busy={feed.isPending}
			className={look}
			onClick={() => feed.mutate({ food: meal.key })}
			size="sm"
			variant="outline"
		>
			Feed {meal.name}
		</Button>
	) : (
		<Button
			className={look}
			nativeButton={false}
			render={<Link href="/shop?category=Pet+Food" />}
			size="sm"
			variant="outline"
		>
			Get pet food
		</Button>
	);
}

/** Who the pet is, and what stops it. */
function ParentWords({
	foods,
	own,
	reason,
}: {
	foods: readonly PetFoodStock[];
	own: OwnPet;
	reason: PetNoPair | PetNotReady | null;
}) {
	return (
		<>
			<p className="break-words font-semibold text-sm leading-tight">
				{nameOf(own)}
			</p>
			<p className="text-muted-foreground text-xs">
				{petGenderText(own.gender)}
				<br />
				Level {own.level}
				<br />
				<span style={{ color: qualityTextColor(own.rarity) }}>
					{own.unusual ? "Unusual " : ""}
					{own.rarity}
				</span>
			</p>
			{reason ? (
				<p className="font-medium text-destructive text-xs">
					{whyNot(reason, own)}
				</p>
			) : null}
			{reason === "NOT_FED" ? <FeedButton foods={foods} own={own} /> : null}
		</>
	);
}

/** The place of one parent: a tap on its picture opens the list to pick from. */
export function ParentSlot({
	foods,
	loading,
	onPick,
	own,
	place,
	reason,
}: {
	foods: readonly PetFoodStock[];
	/** A pet is picked and on its way. */
	loading: boolean;
	/** Left out while there is nothing to pick from. */
	onPick: (() => void) | undefined;
	own: OwnPet | null;
	place: "first" | "partner";
	reason: PetNoPair | PetNotReady | null;
}) {
	if (loading) {
		return (
			<SumPlace
				picture={<Skeleton className="aspect-square w-full rounded-xl" />}
				place={place}
			/>
		);
	}
	const who = place === "first" ? "pet" : "partner";
	return (
		<SumPlace
			picture={
				// One button, empty or not: the list gives the focus back to it.
				<button
					className="group relative aspect-square w-full rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed"
					disabled={!onPick}
					onClick={onPick}
					type="button"
				>
					{own ? (
						<>
							<ItemTile
								beside="name"
								className="rounded-xl"
								item={choiceOf(own)}
								size="fill"
								sizes="(min-width: 640px) 12rem, 30vw"
								tooltip={false}
							/>
							{onPick ? (
								<span className="absolute inset-x-1 bottom-1 rounded-md bg-background/90 py-0.5 font-medium text-foreground text-xs group-hover:bg-background">
									Change<span className="sr-only"> this {who}</span>
								</span>
							) : null}
						</>
					) : (
						<span className="flex size-full flex-col items-center justify-center gap-1.5 rounded-xl bg-tint p-1 font-medium text-sm leading-tight group-hover:bg-tint-strong group-disabled:opacity-60">
							<PawPrintIcon aria-hidden="true" className="size-6 sm:size-8" />
							{onPick ? `Pick a ${who}` : `No ${who} yet`}
						</span>
					)}
				</button>
			}
			place={place}
		>
			{own ? <ParentWords foods={foods} own={own} reason={reason} /> : null}
		</SumPlace>
	);
}
