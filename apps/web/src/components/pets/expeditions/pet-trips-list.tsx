"use client";

import { expeditionPlace, placeMap } from "@hype/contracts/pets/expeditions";
import type { Expedition } from "@hype/contracts/pets/expeditions-api";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PackageOpenIcon } from "lucide-react";
import Link from "next/link";

import { MapPicture } from "@/components/servers/map-picture";
import { TimeLeft } from "@/components/supply/time-left";

import { useCollectTrip } from "./expeditions-api";
import { PlaceJoin } from "./place-join";

/** Collects one trip; the window with what they found opens by itself. */
export function CollectButton({
	className,
	onCollected,
	tripId,
}: {
	className?: string;
	onCollected?: () => void;
	tripId: string;
}) {
	const collect = useCollectTrip(onCollected);
	return (
		<Button
			busy={collect.isPending || collect.isSuccess}
			className={className}
			onClick={() => collect.mutate({ tripId })}
			size="sm"
		>
			<PackageOpenIcon aria-hidden="true" />
			Collect
		</Button>
	);
}

function Trip({
	now,
	onBack,
	trip,
}: {
	now: string;
	onBack: () => void;
	trip: Expedition;
}) {
	const place = expeditionPlace(trip.place);
	const names = trip.pets.map(({ name, speciesName }) => name || speciesName);
	return (
		<li className="flex flex-wrap items-center gap-3 rounded-xl bg-card p-3 text-sm">
			<MapPicture
				className="aspect-video w-20 shrink-0 rounded-lg sm:w-28"
				map={placeMap(place)}
				px={112}
			/>
			<div className="min-w-0 flex-1">
				<Link
					className="font-semibold underline-offset-2 hover:underline"
					href="/pets/expeditions"
				>
					{trip.result
						? `Your pets are back from ${place.name}`
						: `Your pets are on ${place.name}`}
				</Link>
				<p className="wrap-anywhere text-muted-foreground">
					{names.join(", ")}
					{trip.result ? null : (
						<>
							{", back in "}
							<TimeLeft onDone={onBack} serverNow={now} to={trip.returnsAt} />
						</>
					)}
				</p>
			</div>
			{trip.result ? (
				<CollectButton className="max-sm:w-full" tripId={trip.id} />
			) : (
				<PlaceJoin className="max-sm:w-full" place={place} />
			)}
		</li>
	);
}

/** A row for each trip: where the pets are, and Collect or a way to help them. */
export function PetTripsList({
	className,
	now,
	onBack,
	trips,
}: {
	className?: string;
	/** `now` of the answer the trips came with. */
	now: string;
	/** A trip is over: ask the server what they found. */
	onBack: () => void;
	trips: readonly Expedition[];
}) {
	return (
		<ul
			aria-label="Your pet expeditions"
			className={cn("space-y-2", className)}
		>
			{trips.map((trip) => (
				<Trip key={trip.id} now={now} onBack={onBack} trip={trip} />
			))}
		</ul>
	);
}
