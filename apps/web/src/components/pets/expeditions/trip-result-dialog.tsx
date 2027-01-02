"use client";

import {
	expeditionPlace,
	openPlaces,
	placeMap,
} from "@hype/contracts/pets/expeditions";
import type { Expedition } from "@hype/contracts/pets/expeditions-api";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { RepeatIcon } from "lucide-react";

import { MapPicture } from "@/components/servers/map-picture";
import { serverDate } from "@/lib/server-date";

import { useSendAgain } from "./expeditions-api";
import { TripResult } from "./trip-card";

/** What a trip brought, once it is collected, and the next one in one tap. */
export function TripResultDialog({
	onOpenChange,
	open,
	trip,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** A trip that was collected. */
	trip: Expedition;
}) {
	const again = useSendAgain(() => onOpenChange(false));
	const place = expeditionPlace(trip.place);
	// A map of the day can be closed by the time they are back.
	const canSend = openPlaces(serverDate()).some(({ key }) => key === place.key);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Back from {place.name}</DialogTitle>
					<DialogDescription>
						{trip.result?.success ? "It went well" : "It did not go well"}. The
						chance was {trip.chancePct}%.
					</DialogDescription>
				</DialogHeader>
				<MapPicture
					className="aspect-video max-h-56 w-full rounded-xl"
					map={placeMap(place)}
					px={800}
				/>
				{trip.result ? <TripResult result={trip.result} /> : null}
				{canSend ? null : (
					<p className="text-muted-foreground text-xs">
						{place.name} is not open today. Pick another map for the next trip.
					</p>
				)}
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Close
					</Button>
					{canSend ? (
						<Button
							busy={again.isPending}
							onClick={() => again.mutate({ tripId: trip.id })}
						>
							<RepeatIcon />
							Send the same team again
						</Button>
					) : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
