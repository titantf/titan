"use client";

import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import type {
	OwnPet,
	PetFoodStock,
	WornPetLook,
} from "@hype/contracts/pets/api";
import {
	isPetFull,
	PET_FOOD_MAX,
	petMealFill,
} from "@hype/contracts/pets/care";
import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { Progress } from "@hype/ui/components/progress";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon, EggIcon, PawPrintIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { INVENTORY_KEY } from "@/components/inventory/hooks";
import { ItemPicture } from "@/components/items/item-picture";
import { useFeedPet, useOwnPets } from "@/components/pets/pet-api";
import { PetPortrait } from "@/components/pets/pet-portrait";
import { usePetsShown } from "@/components/pets/use-pets-shown";
import { useFlags } from "@/hooks/use-flags";
import { useT } from "@/i18n/provider";

import { WidgetEmpty, WidgetLoading } from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";
import { useWidgetRoomy } from "../widget-roomy";
import { petMeals, quickPetState } from "./quick-model";
import { useOnePress } from "./use-one-press";

const HatchDialog = dynamic(
	() => import("@/components/pets/hatch-dialog").then((m) => m.HatchDialog),
	{ ssr: false }
);

/** One tap feeds the best food; the arrow picks another. */
function FeedButtons({
	best,
	held,
	pet,
}: {
	best: PetFoodStock;
	held: readonly PetFoodStock[];
	pet: OwnPet;
}) {
	const t = useT();
	const roomy = useWidgetRoomy();
	const feed = useFeedPet(pet.id);
	const { busy, press } = useOnePress(INVENTORY_KEY);
	const eat = ({ key }: PetFoodStock) =>
		press(key, () => feed.mutateAsync({ food: key }));
	const height = roomy ? "h-11" : "h-8";
	return (
		<div className="flex gap-px">
			<Button
				busy={busy !== null}
				className={cn(
					"min-w-0 flex-1",
					height,
					held.length > 1 && "rounded-r-none"
				)}
				onClick={() => eat(best)}
			>
				<span className="truncate">
					{t("Feed {name}", { name: best.name })}
				</span>
			</Button>
			{held.length > 1 ? (
				<DropdownMenu>
					<DropdownMenuTrigger
						render={
							<Button
								aria-label={t("Pick another food")}
								className={cn("rounded-l-none", height, roomy && "w-11")}
								disabled={busy !== null}
								size="icon"
							/>
						}
					>
						<ChevronDownIcon />
					</DropdownMenuTrigger>
					<DropdownMenuContent
						align="end"
						className="w-64"
						phoneTitle={t("Pick another food")}
					>
						{held.map((food) => {
							const favourite = food.key === pet.favouriteFood;
							const stock = {
								count: food.count,
								percent: petMealFill(food.fill, favourite),
							};
							return (
								<DropdownMenuItem
									className="gap-2.5"
									key={food.key}
									onClick={() => eat(food)}
								>
									<ItemPicture
										alt=""
										className="size-8 shrink-0 object-contain"
										item={food.item}
										preview={false}
										size={64}
									/>
									<span className="min-w-0 flex-1">
										{food.name}
										<span className="block text-muted-foreground text-xs">
											{favourite
												? t(
														"You have {count}, fills {percent}%, its favourite",
														stock
													)
												: t("You have {count}, fills {percent}%", stock)}
										</span>
									</span>
								</DropdownMenuItem>
							);
						})}
					</DropdownMenuContent>
				</DropdownMenu>
			) : null}
		</div>
	);
}

/** The worn pet: who it is, how full it is, and its food. */
function WornPet({
	foods,
	look,
	pet,
}: {
	foods: readonly PetFoodStock[];
	/** The player skin it is shown as in game (#366). */
	look: WornPetLook | null;
	pet: OwnPet;
}) {
	const t = useT();
	const roomy = useWidgetRoomy();
	const { best, held } = petMeals(pet, foods);
	const name = pet.name || pet.speciesName;
	const full = isPetFull(pet.food);
	return (
		<div className="space-y-3">
			<div className="flex items-center gap-3">
				<Link
					aria-label={t("Open {name}", { name })}
					className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-foreground/[0.06] outline-none hover:bg-foreground/[0.1] focus-visible:ring-2 focus-visible:ring-ring"
					href={`/inventory/me?inspect=${pet.id}` as Route}
				>
					<PetPortrait
						className="size-12"
						item={pet.item}
						pet={{
							...pet,
							...look,
							// In game the effect of its title goes before its small one.
							unusual: pet.unusual ?? pet.title?.unusual,
						}}
					/>
				</Link>
				<div className="min-w-0 flex-1 space-y-1.5">
					<p className="flex items-baseline justify-between gap-2 text-sm">
						<span className="truncate font-semibold">{name}</span>
						<span className="shrink-0 text-muted-foreground text-xs">
							{t("Level {level}", { level: pet.level })}
						</span>
					</p>
					<Progress
						aria-label={t("Food")}
						max={PET_FOOD_MAX}
						value={pet.food}
					/>
					<p className="text-muted-foreground text-xs tabular-nums">
						{full
							? t("Your pet is full.")
							: t("{percent}% full", { percent: pet.food })}
					</p>
				</div>
			</div>
			{best ? <FeedButtons best={best} held={held} pet={pet} /> : null}
			{full || best ? null : (
				<Link
					className={cn(
						buttonVariants({ variant: "outline" }),
						"w-full",
						roomy && "h-11"
					)}
					href={"/shop?category=Pet+Food" as Route}
				>
					{t("Get food")}
				</Link>
			)}
		</div>
	);
}

/** Your pet: feed the one you wear, else choose one, else hatch an egg. */
export function QuickPet() {
	const t = useT();
	const shown = usePetsShown();
	const roomy = useWidgetRoomy();
	const { minor } = useFlags();
	const [hatching, setHatching] = useState(false);
	const pets = useOwnPets(shown);
	const { data } = pets;
	if (!shown) {
		return null;
	}
	if (!data) {
		return firstLoad(pets) ? (
			<WidgetLoading rows={2} />
		) : (
			<WidgetFailed icon={PawPrintIcon} queries={[pets]}>
				{t("Your pet could not be loaded.")}
			</WidgetFailed>
		);
	}
	const state = quickPetState(data, !minor);
	const height = roomy ? "h-11" : "h-8";
	if (state.kind === "worn") {
		return <WornPet foods={data.foods} look={data.look} pet={state.pet} />;
	}
	if (state.kind === "choose") {
		return (
			<div className="flex items-center gap-3">
				<WidgetEmpty icon={PawPrintIcon}>
					{t("No pet is with you.")}
				</WidgetEmpty>
				<Link
					className={cn(buttonVariants(), "ml-auto", height)}
					href={`/inventory/me?category=${PET_ITEM_TYPE}` as Route}
				>
					{t("Choose a pet")}
				</Link>
			</div>
		);
	}
	if (state.kind === "none") {
		return null;
	}
	const { egg } = state;
	return (
		<div className="flex items-center gap-3">
			<WidgetEmpty icon={EggIcon}>
				{t("Your first pet is in an egg.")}
			</WidgetEmpty>
			<Button
				className={cn("ml-auto", height)}
				onClick={() => setHatching(true)}
			>
				{t("Hatch")}
			</Button>
			{hatching ? (
				<HatchDialog
					egg={{
						function: egg.item.function,
						id: egg.id,
						itemId: egg.item.itemId,
					}}
					onOpenChange={setHatching}
					open
				/>
			) : null}
		</div>
	);
}
