"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import Link from "next/link";

import { VOTES_PAGES } from "@/config/workshop-pages";

/**
 * The vote was sent before, no answer came back, and the form changed since.
 * It may exist already, so a second one is the player's own choice.
 */
export function VoteSentNotice({
	busy,
	onCreateAnother,
}: {
	busy: boolean;
	onCreateAnother: () => void;
}) {
	return (
		<Alert className="mt-4">
			<AlertTitle>You sent this vote before your last change</AlertTitle>
			<AlertDescription>
				<p>
					Look in{" "}
					<Link
						className="font-medium text-foreground underline underline-offset-4"
						href={VOTES_PAGES.mine.path}
					>
						My votes
					</Link>{" "}
					first. If it is there, you can edit it. Another vote costs one more
					ticket.
				</p>
				<Button
					busy={busy}
					className="mt-2"
					onClick={onCreateAnother}
					size="sm"
					type="button"
					variant="outline"
				>
					Create another vote
				</Button>
			</AlertDescription>
		</Alert>
	);
}
