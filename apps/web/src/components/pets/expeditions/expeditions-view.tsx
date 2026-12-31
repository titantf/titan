"use client";

import { EXPEDITION_MAX_TRIPS } from "@hype/contracts/pets/expeditions";
import type { ExpeditionsResponse } from "@hype/contracts/pets/expeditions-api";
import { Skeleton } from "@hype/ui/components/skeleton";

import { QueryError } from "@/components/site/query-state";

import { useExpeditions } from "./expeditions-api";
import { SendForm } from "./send-form";
import { PastTrip, TripCard } from "./trip-card";

/** Pet expeditions (#3612): the trips that are out, then the next one to send. */
export function ExpeditionsView({
	initial,
	petIds,
}: {
	initial: ExpeditionsResponse | undefined;
	/** The pets the player came from. */
	petIds: readonly string[];
}) {
	const answer = useExpeditions(initial);
	if (!answer.data) {
		return answer.error ? (
			<QueryError
				error={answer.error}
				onRetry={() => answer.refetch()}
				title="Couldn't load your expeditions"
			/>
		) : (
			<Skeleton className="h-96 w-full" />
		);
	}
	const { eggFoundAt, now, recent, trips } = answer.data;
	return (
		<div className="space-y-4">
			{trips.map((trip) => (
				<TripCard
					key={trip.id}
					now={now}
					onBack={() => answer.refetch()}
					trip={trip}
				/>
			))}
			{trips.length < EXPEDITION_MAX_TRIPS ? (
				<SendForm eggFoundAt={eggFoundAt} petIds={petIds} />
			) : (
				<p className="text-muted-foreground text-sm">
					You can have {EXPEDITION_MAX_TRIPS} expeditions at a time. Collect one
					to send the next.
				</p>
			)}
			{recent.length > 0 ? (
				<section className="space-y-2">
					<h2 className="font-semibold text-lg">Last expeditions</h2>
					{recent.map((trip) => (
						<PastTrip key={trip.id} trip={trip} />
					))}
				</section>
			) : null}
		</div>
	);
}
