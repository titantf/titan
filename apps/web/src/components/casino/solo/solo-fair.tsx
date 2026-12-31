import type { SoloVerification } from "@hype/contracts/solo";
import type { SoloGame } from "@hype/contracts/solo-rules";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { CheckIcon, SearchIcon, XIcon } from "lucide-react";

import { ViewerDate } from "@/components/core/viewer-date";
import { apiGetOrNull } from "@/lib/api";
import { roundName } from "../crash/crash-mark";
import { FairRow } from "../provably-fair";
import { fairResultText } from "./solo-state";

const NUMBER_RE = /^[1-9]\d{0,11}$/;

function Result({ result }: { result: SoloVerification | null }) {
	if (!result) {
		return (
			<p className="text-muted-foreground text-sm">
				The round has either not yet ended or does not exist.
			</p>
		);
	}
	return (
		<div className="space-y-2">
			<p
				className={`flex items-center gap-2 font-medium ${result.matches ? "text-success" : "text-destructive"}`}
			>
				{result.matches ? (
					<CheckIcon className="size-4" />
				) : (
					<XIcon className="size-4" />
				)}
				{result.matches ? "Verified" : "Hash mismatch"}
			</p>
			<dl className="divide-y">
				<FairRow label="Round" value={roundName(result.table, result.number)} />
				<FairRow
					label="Date"
					value={<ViewerDate at={result.settledAt} format="time" />}
				/>
				<FairRow label="In words" value={fairResultText(result)} />
				<FairRow label="Result" value={result.result} />
				<FairRow label="Result from the seeds" value={result.computedResult} />
				<FairRow label="Server seed" value={result.serverSeed} />
				<FairRow label="Public seed" value={result.publicSeed} />
				<FairRow label="Hash before the round" value={result.hash} />
				<FairRow label="Recomputed hash" value={result.computedHash} />
			</dl>
		</div>
	);
}

/**
 * Finds a round that is over and works it out again. A plain GET form, so it
 * works without JavaScript. By number and not by hash as in crash: every list
 * of these games shows the number.
 */
export async function SoloFairCheck({
	game,
	number,
}: {
	game: SoloGame;
	/** Of the address: anything can stand there. */
	number: string | string[] | undefined;
}) {
	const valid = typeof number === "string" && NUMBER_RE.test(number);
	const result = valid
		? await apiGetOrNull<SoloVerification>(`/api/casino/${game}/verify`, {
				number,
			})
		: null;
	return (
		<Card>
			<CardHeader>
				<CardTitle>Verify a round</CardTitle>
				<CardDescription>
					Enter the number of a round that is over to see and check its seeds.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				<form
					action={`/arcade/${game}/fair`}
					className="flex max-w-sm items-end gap-2"
					method="get"
				>
					<label className="min-w-0 flex-1 space-y-1" htmlFor="solo-round">
						<span className="block text-muted-foreground text-sm">
							Round number
						</span>
						<Input
							autoComplete="off"
							className="tabular-nums"
							defaultValue={valid ? number : ""}
							id="solo-round"
							inputMode="numeric"
							maxLength={12}
							name="number"
							pattern="[1-9][0-9]*"
							required
						/>
					</label>
					<Button type="submit">
						<SearchIcon />
						Verify
					</Button>
				</form>
				{valid ? <Result result={result} /> : null}
				{number && !valid ? (
					<p className="text-destructive text-sm">
						That is not a round number.
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}
