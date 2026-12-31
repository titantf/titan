import type { SoloNext } from "@hype/contracts/solo";
import type { SoloGame } from "@hype/contracts/solo-rules";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";

/**
 * The hash of the round the player bets on next, or is in now: it fixes the
 * result before the bet. A visitor has no round yet.
 */
export function SoloRoundPanel({
	checkable,
	game,
	open,
	round,
}: {
	/** The number of the last round that is over. */
	checkable: number | null;
	game: SoloGame;
	/** The round is running. */
	open: boolean;
	round: SoloNext | null;
}) {
	const fair = `/arcade/${game}/fair`;
	return (
		<Card className="self-start">
			<CardHeader>
				<CardTitle>
					{open ? "Your round" : "Your next round"}
					{round ? ` ${round.number}` : null}
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-4">
				{round ? (
					<dl className="space-y-1.5 text-muted-foreground text-xs">
						<div>
							<dt>Hash of the result</dt>
							<dd className="break-all text-foreground">{round.hash}</dd>
						</div>
						<div>
							<dt>Public seed</dt>
							<dd className="break-all text-foreground">{round.publicSeed}</dd>
						</div>
					</dl>
				) : null}
				<p className="text-muted-foreground text-xs">
					{round
						? "The result is fixed before you bet, and this hash proves it. Once a round is over you can "
						: "The result of every round is fixed before the bet. Its hash stands here once you are signed in. You can "}
					<Link
						className="text-foreground underline underline-offset-2"
						href={
							(checkable === null
								? fair
								: `${fair}?number=${checkable}`) as Route
						}
					>
						{checkable === null ? "check a round" : `check round ${checkable}`}
					</Link>
					.
				</p>
			</CardContent>
		</Card>
	);
}
