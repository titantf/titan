"use client";

import {
	dailyPlaces,
	EXPEDITION_LEVEL_RULES,
	EXPEDITION_PLACES,
	type ExpeditionPlace,
	type ExpeditionPlaceKey,
	expeditionPlace,
	placeMap,
} from "@hype/contracts/pets/expeditions";
import { PET_MOOD_NAMES } from "@hype/contracts/pets/words";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { useId, useState } from "react";

import { MapPicture } from "@/components/servers/map-picture";

import { PlaceJoin } from "./place-join";

const LEVEL_LOOK = {
	easy: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
	hard: "bg-red-500/15 text-red-800 dark:text-red-300",
	medium: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
} as const;
const BADGE = "w-fit rounded-md px-1.5 py-0.5 font-medium text-xs";

/** What a player compares maps by. */
function PlaceFacts({ daily, level, moods, name }: ExpeditionPlace) {
	return (
		<>
			<span className="font-semibold leading-tight">{name}</span>
			<span className="flex flex-wrap gap-1">
				<span className={cn(BADGE, LEVEL_LOOK[level])}>
					{EXPEDITION_LEVEL_RULES[level].name}
				</span>
				{daily ? (
					<span className={cn(BADGE, "bg-brand text-brand-foreground")}>
						Better finds
					</span>
				) : null}
			</span>
			<span className="text-muted-foreground text-xs">
				Suits {moods.map((mood) => PET_MOOD_NAMES[mood]).join(" and ")}
			</span>
		</>
	);
}

interface PickerProps {
	/** The day decides which maps are open. */
	now: Date;
	onPick: (place: ExpeditionPlaceKey) => void;
	picked: ExpeditionPlaceKey;
}

function PlaceOption({
	group,
	onPick,
	picked,
	place,
}: Omit<PickerProps, "now"> & { group: string; place: ExpeditionPlace }) {
	const { key } = place;
	return (
		<div
			className={cn(
				"flex flex-col overflow-hidden rounded-xl bg-tint text-sm ring-2 ring-transparent hover:bg-tint-strong has-[input:focus-visible]:ring-ring",
				picked === key && "ring-brand-text"
			)}
		>
			<label className="flex grow cursor-pointer flex-col">
				<input
					checked={picked === key}
					className="sr-only"
					name={group}
					onChange={() => onPick(key)}
					type="radio"
					value={key}
				/>
				<MapPicture className="aspect-video w-full" map={placeMap(place)} />
				<span className="flex flex-col gap-1.5 p-3">
					<PlaceFacts {...place} />
				</span>
			</label>
			<PlaceJoin className="px-3 pb-3" place={place} />
		</div>
	);
}

/** Every map that is open: those of the day first. */
function PlaceGrid({ now, ...pick }: PickerProps) {
	const group = useId();
	return (
		<div className="space-y-4">
			{[
				{ places: dailyPlaces(now), title: "Only today" },
				{ places: EXPEDITION_PLACES, title: "Always open" },
			].map(({ places, title }) => (
				<fieldset className="space-y-2" key={title}>
					<legend className="font-medium text-muted-foreground text-sm">
						{title}
					</legend>
					<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
						{places.map((place) => (
							<PlaceOption
								{...pick}
								group={group}
								key={place.key}
								place={place}
							/>
						))}
					</div>
				</fieldset>
			))}
		</div>
	);
}

/**
 * The maps with their pictures, each with how hard it is, which pets do well
 * there and a server that plays it now. On a phone the one that is picked
 * shows, and the others open in a drawer.
 */
export function MapPicker({ now, onPick, picked }: PickerProps) {
	const [open, setOpen] = useState(false);
	const place = expeditionPlace(picked);
	return (
		<div className="space-y-2">
			<p className="font-semibold">Map</p>
			<div className="max-md:hidden">
				<PlaceGrid now={now} onPick={onPick} picked={picked} />
			</div>
			<div className="overflow-hidden rounded-xl bg-tint md:hidden">
				<button
					className="flex w-full flex-col text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={() => setOpen(true)}
					type="button"
				>
					<MapPicture
						className="aspect-video max-h-48 w-full"
						map={placeMap(place)}
						px={800}
					/>
					<span className="flex w-full items-center gap-3 p-3">
						<span className="flex min-w-0 grow flex-col gap-1.5">
							<PlaceFacts {...place} />
						</span>
						<span className="flex shrink-0 items-center gap-1 font-medium">
							Change map
							<ChevronDownIcon aria-hidden="true" className="size-4" />
						</span>
					</span>
				</button>
				<PlaceJoin className="px-3 pb-3" place={place} />
			</div>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Pick a map</DialogTitle>
						<DialogDescription>
							Three maps change each day. Food and eggs are found there twice as
							often.
						</DialogDescription>
					</DialogHeader>
					<PlaceGrid
						now={now}
						onPick={(key) => {
							onPick(key);
							setOpen(false);
						}}
						picked={picked}
					/>
				</DialogContent>
			</Dialog>
		</div>
	);
}
