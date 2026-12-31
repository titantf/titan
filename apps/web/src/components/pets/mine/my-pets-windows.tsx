"use client";

// The windows of My pets (#4585), once for the whole list: a card only says
// which pet and what for.
import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import dynamic from "next/dynamic";

import { useInvalidateInventory } from "@/components/inventory/hooks";

import { PetFood } from "../pet-care";
import { nameOf } from "../pet-choice";
import { PetNameDialog } from "../pet-name-dialog";
import type { PetAct } from "./my-pet-card";

/* The sell forms are chunks of their own, loaded on first open. */
const SellItemDialog = dynamic(
	() =>
		import("@/components/market/sell-item-dialog").then(
			(m) => m.SellItemDialog
		),
	{ ssr: false }
);
const SellPetsDialog = dynamic(
	() => import("./sell-pets-dialog").then((m) => m.SellPetsDialog),
	{ ssr: false }
);

/** What is open: a window of one pet, or the prices of several. */
export type PetWindow =
	| { act: PetAct; id: string }
	| { act: "sellSeveral"; kept: string | null; pets: readonly OwnPet[] };

export function MyPetsWindows({
	foods,
	onClose,
	onStarted,
	pets,
	window: open,
}: {
	foods: readonly PetFoodStock[];
	onClose: () => void;
	/** A saved job took the picked pets. */
	onStarted: () => void;
	/** The pets at home, as they are now. */
	pets: readonly OwnPet[];
	window: PetWindow;
}) {
	const refresh = useInvalidateInventory();
	const onOpenChange = (next: boolean) => {
		if (!next) {
			onClose();
		}
	};
	if (open.act === "sellSeveral") {
		return (
			<SellPetsDialog
				kept={open.kept}
				onOpenChange={onOpenChange}
				onStarted={() => {
					onClose();
					onStarted();
				}}
				pets={open.pets}
			/>
		);
	}
	const { act, id } = open;
	if (act === "sell") {
		return (
			<SellItemDialog
				initialItemId={id}
				onListed={refresh}
				onOpenChange={onOpenChange}
				open
			/>
		);
	}
	// It can leave the bag while its window is open, on another page.
	const own = pets.find((pet) => pet.id === id);
	if (!own) {
		return null;
	}
	if (act === "name") {
		return (
			<PetNameDialog
				name={own.name}
				onOpenChange={onOpenChange}
				open
				petId={id}
				speciesName={own.speciesName}
			/>
		);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Feed {nameOf(own)}</DialogTitle>
					<DialogDescription>
						A hungry pet's perks are weaker, and a starving one has none.
					</DialogDescription>
				</DialogHeader>
				<PetFood foods={foods} own={own} petId={id} />
			</DialogContent>
		</Dialog>
	);
}
