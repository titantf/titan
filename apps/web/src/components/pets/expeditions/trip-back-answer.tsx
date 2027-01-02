"use client";

import { expeditionBackTrip } from "@hype/contracts/pets/expeditions";

import { useExpeditions } from "./expeditions-api";
import { CollectButton } from "./pet-trips-list";

interface AnswerProps {
	className?: string;
	onAnswered: () => void;
}

function Answer({
	className,
	onAnswered,
	tripId,
}: AnswerProps & { tripId: string }) {
	const { data } = useExpeditions(undefined);
	const waits = data?.trips.some(({ id, result }) => id === tripId && result);
	return waits ? (
		// Above the row's own full-size link.
		<div className="pointer-events-auto relative z-10 mt-2 flex w-fit">
			<CollectButton
				className={className}
				onCollected={onAnswered}
				tripId={tripId}
			/>
		</div>
	) : null;
}

/**
 * Collect right on a "Your pets are back" notification (#6995), until they are
 * collected. Nothing for any other notification.
 */
export function TripBackAnswer({
	notice,
	...props
}: AnswerProps & { notice: { href: string | null; type: string } }) {
	const tripId = expeditionBackTrip(notice);
	return tripId ? <Answer {...props} tripId={tripId} /> : null;
}
