"use client";

import type { AgeStatus } from "@hype/contracts/age";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";

import { AdultGateBody } from "./adult-gate";

/** The 18+ question as the page, in front of the arcade (arcade-age-gate.tsx). */
export function ArcadeAdultCard({
	onAnswered,
}: {
	onAnswered: (age: AgeStatus) => void;
}) {
	return (
		<div className="flex justify-center py-6">
			<Card className="w-full max-w-lg">
				<CardHeader>
					<CardTitle>Confirm you are 18 or older</CardTitle>
				</CardHeader>
				<CardContent>
					<AdultGateBody for="arcade" onAnswered={onAnswered} />
				</CardContent>
			</Card>
		</div>
	);
}
