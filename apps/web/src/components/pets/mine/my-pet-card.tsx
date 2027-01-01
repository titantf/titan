"use client";

import type { OwnPet } from "@hype/contracts/pets/api";
import type { PetHunger } from "@hype/contracts/pets/care";
import { petGenderText } from "@hype/contracts/pets/gender";
import { PET_MOOD_NAMES } from "@hype/contracts/pets/words";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { cn } from "@hype/ui/lib/utils";
import {
	EllipsisIcon,
	EyeIcon,
	HandshakeIcon,
	HeartIcon,
	MapIcon,
	PenLineIcon,
	TagIcon,
	UtensilsIcon,
	VenusAndMarsIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { RowCheckbox } from "@/components/admin/bulk/bulk-bar";
import type { BulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { itemNow, useWishBusy } from "@/components/inventory/item-now";
import { ItemTile } from "@/components/items/item-tile";

import { choiceOf, nameOf } from "../pet-choice";
import { PetWearButton } from "../pet-wear-button";
import { type MyPet, type PetStatusLine, tripHref } from "./mine-list";

/** What the page opens a window for. */
export type PetAct = "feed" | "name" | "sell";

const PICTURE_SIZES =
	"(min-width: 1280px) 230px, (min-width: 640px) 30vw, 45vw";

const HUNGER_WORDS: Record<PetHunger, string> = {
	fed: "Fed",
	hungry: "Hungry",
	starving: "Starving",
};
const HUNGER_LOOK: Record<PetHunger, string> = {
	fed: "",
	hungry: "font-semibold text-foreground",
	starving: "font-semibold text-destructive",
};

const openWindow = (id: string) => itemNow({ copyId: id, want: "window" });

/** Everything else a pet at home can do. */
function PetMenu({
	minor,
	onAct,
	own,
}: {
	minor: boolean;
	onAct: (act: PetAct, id: string) => void;
	own: OwnPet;
}) {
	const { favourite, id } = own;
	const worn = own.equipped || own.inLoadout;
	const stays = worn || favourite;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						aria-label={`More for ${nameOf(own)}`}
						size="icon-sm"
						variant="ghost"
					/>
				}
			>
				<EllipsisIcon />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-56">
				<DropdownMenuItem onClick={() => openWindow(id)}>
					<EyeIcon /> See everything
				</DropdownMenuItem>
				<DropdownMenuItem onClick={() => onAct("name", id)}>
					<PenLineIcon /> {own.name ? "Change name" : "Give a name"}
				</DropdownMenuItem>
				<DropdownMenuItem render={<Link href={tripHref([id]) as Route} />}>
					<MapIcon /> Send on an expedition
				</DropdownMenuItem>
				{minor ? null : (
					<DropdownMenuItem
						render={<Link href={`/pets/breeding?pet=${id}` as Route} />}
					>
						<VenusAndMarsIcon /> Breed
					</DropdownMenuItem>
				)}
				<DropdownMenuItem disabled={stays} onClick={() => onAct("sell", id)}>
					<TagIcon /> Sell on the Market
				</DropdownMenuItem>
				{stays ? (
					<DropdownMenuItem disabled>
						<HandshakeIcon /> Trade
					</DropdownMenuItem>
				) : (
					<DropdownMenuItem
						render={<Link href={`/market/posts/new?item=${id}` as Route} />}
					>
						<HandshakeIcon /> Trade
					</DropdownMenuItem>
				)}
				{stays ? (
					<p className="px-1.5 py-1 text-muted-foreground text-xs">
						{worn
							? "Take it off in every loadout before you sell or trade it."
							: "Take it out of your favourites before you sell or trade it."}
					</p>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Tick, heart and menu: over the picture, so they hide none of its marks. */
function CardTop({
	hearting,
	minor,
	onAct,
	onFavourite,
	own,
	selection,
}: {
	hearting: boolean;
	minor: boolean;
	onAct: (act: PetAct, id: string) => void;
	onFavourite: (own: OwnPet) => void;
	own: OwnPet;
	selection: BulkSelection;
}) {
	const name = nameOf(own);
	return (
		<div className="flex items-center gap-1 pl-1">
			<span className="mr-auto flex">
				<RowCheckbox id={own.id} label={name} selection={selection} />
			</span>
			<Button
				aria-label={
					own.favourite
						? `Take ${name} out of your favourites`
						: `Make ${name} a favourite`
				}
				aria-pressed={own.favourite}
				busy={hearting}
				onClick={() => onFavourite(own)}
				size="icon-sm"
				variant="ghost"
			>
				<HeartIcon
					className={cn(own.favourite && "fill-current text-[rgb(235_75_75)]")}
				/>
			</Button>
			<PetMenu minor={minor} onAct={onAct} own={own} />
		</div>
	);
}

/** What the pet is and how it does. */
function Facts({ line, own }: { line: PetStatusLine; own: OwnPet }) {
	return (
		<div className="min-w-0 space-y-0.5">
			<h3 className="wrap-anywhere font-semibold text-sm leading-snug">
				{nameOf(own)}
			</h3>
			<div className="text-muted-foreground text-xs">
				<p>
					{own.name ? `${own.speciesName}, ` : ""}
					{own.rarity}
				</p>
				<p>
					Level {own.level}, {petGenderText(own.gender)}
				</p>
				<p>
					<span className={HUNGER_LOOK[own.hunger]}>
						{HUNGER_WORDS[own.hunger]} {own.food}%
					</span>
					, {PET_MOOD_NAMES[own.mood]}
				</p>
				<p>
					{line.href ? (
						<Link
							className="underline underline-offset-2"
							href={line.href as Route}
						>
							{line.text}
						</Link>
					) : (
						line.text
					)}
				</p>
			</div>
		</div>
	);
}

/**
 * One pet of the player (#4585): what it is, what it does now, and all its
 * owner can do with it. A pet that is away only says where it is.
 */
export function MyPetCard({
	hearting,
	line,
	minor,
	onAct,
	onFavourite,
	pet: { away, id, own },
	priority,
	selection,
}: {
	/** Its heart is being saved. */
	hearting: boolean;
	line: PetStatusLine;
	minor: boolean;
	onAct: (act: PetAct, id: string) => void;
	onFavourite: (own: OwnPet) => void;
	pet: MyPet;
	/** Its picture is on the first screen. */
	priority: boolean;
	selection: BulkSelection;
}) {
	const opening = useWishBusy(id);
	return (
		<article
			aria-busy={opening}
			className={cn(
				"flex w-full flex-col gap-2 rounded-xl bg-card p-2 sm:p-3",
				selection.isPicked(id) && !away && "ring-2 ring-primary"
			)}
		>
			{away ? null : (
				<CardTop
					hearting={hearting}
					minor={minor}
					onAct={onAct}
					onFavourite={onFavourite}
					own={own}
					selection={selection}
				/>
			)}
			<ItemTile
				beside="name"
				item={choiceOf(own)}
				label={away ? undefined : `See everything about ${nameOf(own)}`}
				onClick={away ? undefined : () => openWindow(id)}
				priority={priority}
				size="fill"
				sizes={PICTURE_SIZES}
				tooltip={false}
			/>
			<Facts line={line} own={own} />
			{away ? null : (
				<div className="mt-auto flex flex-wrap gap-1.5">
					<PetWearButton copyId={id} item={own.item} worn={own.equipped} />
					<Button
						aria-label={`Feed ${nameOf(own)}`}
						onClick={() => onAct("feed", id)}
						size="sm"
						variant="outline"
					>
						<UtensilsIcon />
						Feed
					</Button>
				</div>
			)}
		</article>
	);
}
