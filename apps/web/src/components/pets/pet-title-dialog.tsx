"use client";

import type {
	OwnPet,
	PetTitleStock,
	SetPetTitleRequest,
} from "@hype/contracts/pets/api";
import {
	PET_EARNED_TITLES,
	type PetEarnedTitleKey,
} from "@hype/contracts/pets/earned-titles";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { CheckIcon } from "lucide-react";
import Link from "next/link";

import { useSetPetTitle } from "./pet-api";

/** The words in their own colour, on the dark of the game: most are light. */
export function PetTitleWords({
	colour,
	text,
}: {
	/** "RRGGBB". */
	colour: string;
	text: string;
}) {
	return (
		<span
			className="inline-block max-w-full break-words rounded bg-[#2a241e] px-2 py-0.5 font-semibold text-sm"
			style={{ color: `#${colour}` }}
		>
			{text}
		</span>
	);
}

interface Row {
	body: SetPetTitleRequest;
	colour: string;
	key: string;
	note: string;
	on: boolean;
	text: string;
}

const itemNote = (title: PetTitleStock, petId: string): string =>
	[
		title.unusual ? `Unusual: ${title.unusual.name}` : "",
		title.onPet && title.onPet !== petId ? "On another pet, moves here" : "",
	]
		.filter(Boolean)
		.join(". ");

const itemRow = (title: PetTitleStock, petId: string): Row => ({
	body: { earned: null, id: title.id },
	colour: title.colour,
	key: title.id,
	note: itemNote(title, petId),
	on: title.onPet === petId,
	text: title.text,
});

const earnedRow = (
	key: PetEarnedTitleKey,
	worn: PetEarnedTitleKey | null
): Row => ({
	body: { earned: key, id: null },
	colour: PET_EARNED_TITLES[key].colour,
	key,
	note: PET_EARNED_TITLES[key].how,
	on: worn === key,
	text: PET_EARNED_TITLES[key].text,
});

function TitleRows({
	disabled,
	label,
	onPick,
	rows,
}: {
	disabled: boolean;
	label: string;
	onPick: (body: SetPetTitleRequest) => void;
	rows: readonly Row[];
}) {
	return rows.length > 0 ? (
		<section className="grid gap-1">
			<h3 className="text-muted-foreground text-xs">{label}</h3>
			<ul aria-label={label} className="grid gap-1">
				{rows.map((row) => (
					<li key={row.key}>
						<Button
							aria-pressed={row.on}
							className="h-auto min-h-11 w-full justify-start gap-3 whitespace-normal py-1.5 text-left"
							disabled={disabled || row.on}
							onClick={() => onPick(row.body)}
							variant="ghost"
						>
							<span className="min-w-0 flex-1">
								<PetTitleWords colour={row.colour} text={row.text} />
								{row.note ? (
									<span className="block text-muted-foreground text-xs">
										{row.note}
									</span>
								) : null}
							</span>
							{row.on ? <CheckIcon aria-hidden /> : null}
						</Button>
					</li>
				))}
			</ul>
		</section>
	) : null;
}

/** Every title for this pet: those you have, and those it has earned. */
export function PetTitleChoices({
	disabled,
	onPick,
	own,
	petId,
	titles,
}: {
	disabled: boolean;
	onPick: (body: SetPetTitleRequest) => void;
	/** Null for a pet that is not among those that were read. */
	own: OwnPet | null;
	petId: string;
	titles: readonly PetTitleStock[];
}) {
	const worn = own?.title?.earned ?? null;
	return (
		<div className="grid max-h-[45dvh] gap-3 overflow-y-auto">
			<TitleRows
				disabled={disabled}
				label="Earned by this pet"
				onPick={onPick}
				rows={(own?.earnedTitles ?? []).map((key) => earnedRow(key, worn))}
			/>
			<TitleRows
				disabled={disabled}
				label="Your pet titles"
				onPick={onPick}
				rows={titles.map((title) => itemRow(title, petId))}
			/>
			{titles.length === 0 ? (
				<p className="text-muted-foreground text-xs">
					You have no pet titles.{" "}
					<Link
						className="underline underline-offset-2"
						href="/shop?category=Pet+Title"
					>
						Get one in the shop
					</Link>
				</p>
			) : null}
		</div>
	);
}

/** The title over a pet's head (#1949). Everyone in the game sees it. */
export function PetTitleDialog({
	onOpenChange,
	open,
	own,
	petId,
	speciesName,
	titles,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	own: OwnPet | null;
	petId: string;
	speciesName: string;
	titles: readonly PetTitleStock[];
}) {
	const change = useSetPetTitle(petId, () => onOpenChange(false));
	const titled =
		Boolean(own?.title) || titles.some(({ onPet }) => onPet === petId);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Title of your {speciesName}</DialogTitle>
					<DialogDescription>
						It stands over your pet in the game. A pet you trade away leaves
						your pet titles with you.
					</DialogDescription>
				</DialogHeader>
				<PetTitleChoices
					disabled={change.isPending}
					onPick={(body) => change.mutate(body)}
					own={own}
					petId={petId}
					titles={titles}
				/>
				<DialogFooter>
					{titled ? (
						<Button
							busy={change.isPending}
							className="sm:mr-auto"
							onClick={() => change.mutate({ earned: null, id: null })}
							variant="ghost"
						>
							Take title off
						</Button>
					) : null}
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Close
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
