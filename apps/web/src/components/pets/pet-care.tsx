"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import {
	isPetFull,
	PET_FOOD_MAX,
	petMealFill,
} from "@hype/contracts/pets/care";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	DoorOpenIcon,
	HeartIcon,
	MapIcon,
	PenLineIcon,
	SparklesIcon,
	TagIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { useIsMinor } from "@/components/age/use-minor";
import { QueryError } from "@/components/site/query-state";

import { useEveryOwnPet, useFeedPet } from "./pet-api";
import { ownPetIn } from "./pet-choice";
import { PetLookDialog } from "./pet-look-dialog";
import { PetNameDialog } from "./pet-name-dialog";
import { PetReleaseDialog } from "./pet-release-dialog";
import { PetTitleDialog, PetTitleWords } from "./pet-title-dialog";
import { PetWearButton } from "./pet-wear-button";

function FoodRow({
	disabled,
	favourite,
	food,
	onFeed,
}: {
	disabled: boolean;
	favourite: boolean;
	food: PetFoodStock;
	onFeed: () => void;
}) {
	return (
		<li className="flex items-center gap-3 px-3 py-1.5 text-sm">
			<span className="min-w-0 flex-1">
				{food.name}
				<span className="block text-muted-foreground text-xs">
					You have {food.count}, fills {petMealFill(food.fill, favourite)}%
					{favourite ? ", its favourite" : ""}
				</span>
			</span>
			<Button
				aria-label={`Feed ${food.name}`}
				disabled={disabled}
				onClick={onFeed}
				size="sm"
				variant="outline"
			>
				Feed
			</Button>
		</li>
	);
}

/** How full the pet is, and a button for every food its owner has. */
export function PetFood({
	foods,
	own,
	petId,
}: {
	foods: readonly PetFoodStock[];
	/** Null for a pet that is not among those that were read. */
	own: OwnPet | null;
	petId: string;
}) {
	const feed = useFeedPet(petId);
	const full = own !== null && isPetFull(own.food);
	const left = foods.filter((food) => food.count > 0);
	return (
		<div className="grid gap-2">
			{own ? (
				<div className="grid gap-1.5">
					<p className="flex justify-between gap-3 text-sm">
						Food
						<span className="text-muted-foreground tabular-nums">
							{own.food}%
						</span>
					</p>
					<Progress aria-label="Food" max={PET_FOOD_MAX} value={own.food} />
				</div>
			) : null}
			{full ? (
				<p className="text-muted-foreground text-xs">Your pet is full.</p>
			) : null}
			{left.length > 0 ? (
				<ul aria-label="Your pet food" className="rounded-lg bg-muted py-1">
					{left.map((food) => (
						<FoodRow
							disabled={full || feed.isPending}
							favourite={own?.favouriteFood === food.key}
							food={food}
							key={food.key}
							onFeed={() => feed.mutate({ food: food.key })}
						/>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-xs">
					You have no pet food.{" "}
					<Link
						className="underline underline-offset-2"
						href="/shop?category=Pet+Food"
					>
						Get some in the shop
					</Link>
				</p>
			)}
		</div>
	);
}

/** What an owner does with a pet (#1608): wear, name, title, feed and breed it, send it out (#3612), change its look (#366), and let it go (#3610). */
export function PetCare({
	item,
	onGone,
	pet,
	stays,
}: {
	item: InventoryRow;
	/** The pet was let go: there is nothing left to show. */
	onGone?: () => void;
	pet: PetCopyView;
	/** It can't leave its owner (now), so it can't be released either. */
	stays: boolean;
}) {
	const pets = useEveryOwnPet(item.id);
	const minor = useIsMinor();
	const [looking, setLooking] = useState(false);
	const [naming, setNaming] = useState(false);
	const [releasing, setReleasing] = useState(false);
	const [titling, setTitling] = useState(false);
	if (pets.error && !pets.data) {
		return (
			<QueryError
				error={pets.error}
				onRetry={() => pets.refetch()}
				title="Couldn't load your pets"
			/>
		);
	}
	if (!pets.data) {
		return <Skeleton className="h-32 w-full" />;
	}
	const own = ownPetIn(pets.data, item.id);
	// It is on a later page of the pets (#5939).
	const waiting = !own && pets.loadingRest;
	const { titles } = pets.data;
	const worn = pets.data.worn?.id === item.id;
	const title = own?.title ?? titles.find(({ onPet }) => onPet === item.id);
	return (
		<div className="grid gap-3 rounded-lg bg-tint p-3">
			<div className="flex flex-wrap gap-2">
				<PetWearButton copyId={item.id} item={item} worn={worn} />
				<Button onClick={() => setNaming(true)} size="sm" variant="outline">
					<PenLineIcon />
					{pet.name ? "Change name" : "Give a name"}
				</Button>
				<Button
					busy={waiting}
					onClick={() => setTitling(true)}
					size="sm"
					variant="outline"
				>
					<TagIcon />
					{title ? "Change title" : "Give a title"}
				</Button>
				<Button onClick={() => setLooking(true)} size="sm" variant="outline">
					<SparklesIcon />
					Change look
				</Button>
				{minor ? null : (
					<Button
						nativeButton={false}
						render={<Link href={`/pets/breeding?pet=${item.id}` as Route} />}
						size="sm"
						variant="outline"
					>
						<HeartIcon />
						Breed
					</Button>
				)}
				<Button
					nativeButton={false}
					render={<Link href={`/pets/expeditions?pet=${item.id}` as Route} />}
					size="sm"
					variant="outline"
				>
					<MapIcon />
					Send out
				</Button>
				{worn || own?.inLoadout || stays ? null : (
					<Button
						onClick={() => setReleasing(true)}
						size="sm"
						variant="outline"
					>
						<DoorOpenIcon />
						Release
					</Button>
				)}
			</div>
			{title ? (
				<p className="flex flex-wrap items-center gap-2 text-sm">
					<PetTitleWords colour={title.colour} text={title.text} />
					{title.unusual ? (
						<span className="text-muted-foreground text-xs">
							Unusual: {title.unusual.name}
						</span>
					) : null}
				</p>
			) : null}
			{waiting ? (
				<Skeleton className="h-32 w-full" />
			) : (
				<PetFood foods={pets.data.foods} own={own} petId={item.id} />
			)}
			{looking ? <PetLookDialog onOpenChange={setLooking} open /> : null}
			{naming ? (
				<PetNameDialog
					name={pet.name}
					onOpenChange={setNaming}
					open
					petId={item.id}
					speciesName={pet.speciesName}
				/>
			) : null}
			{releasing ? (
				<PetReleaseDialog
					name={pet.name || pet.speciesName}
					onGone={onGone}
					onOpenChange={setReleasing}
					open
					petId={item.id}
				/>
			) : null}
			{titling ? (
				<PetTitleDialog
					onOpenChange={setTitling}
					open
					own={own}
					petId={item.id}
					speciesName={pet.speciesName}
					titles={titles}
				/>
			) : null}
		</div>
	);
}
