"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { CreditWords } from "./credit-words";
import type { DisplayState } from "./hub-model";
import { holdingWords, takeWords } from "./take-words";
import type { HubActions, HubContract } from "./types";

/**
 * Take a job, side or class contract off the board. The confirm (a drawer on
 * a phone) says the time limit and what dropping costs first. A refusal is
 * shown under the card's button in the server's words; the hub that comes
 * back with it may lock the card, whose reason is then on its clock strip.
 */
export function TakeAction({
	contract,
	state,
	signedIn,
	holding,
	pending,
	onTake,
}: {
	contract: HubContract;
	state: DisplayState;
	signedIn: boolean;
	/** Name of the contract the player has open (one at a time), or null. */
	holding: string | null;
	pending: boolean;
	onTake: HubActions["onTake"];
}) {
	const [open, setOpen] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const words = takeWords(contract);
	if (!signedIn) {
		return state === "offered" ? (
			<a
				className={cn(
					buttonVariants({ size: "lg", variant: "outline" }),
					// A narrow card wraps the words instead of running over the edge.
					"h-auto min-h-9 w-full whitespace-normal py-2 text-center"
				)}
				href={steamSignInUrl("/contracts")}
			>
				{words.signIn}
			</a>
		) : null;
	}
	const refusal = error ? (
		<p className="text-destructive text-sm" role="alert">
			{error}
		</p>
	) : null;
	if (state !== "offered") {
		return refusal;
	}
	if (holding) {
		return (
			<p className="text-muted-foreground text-sm">{holdingWords(holding)}</p>
		);
	}
	const take = async () => {
		setError(await onTake(contract.id));
	};
	return (
		<div className="space-y-2">
			<Button
				className="w-full"
				disabled={pending}
				onClick={() => {
					setError(null);
					setOpen(true);
				}}
				size="lg"
				variant="outline"
			>
				{pending ? "Taking…" : words.button}
			</Button>
			{refusal}
			<ConfirmDialog
				confirmLabel={words.button}
				description={
					<CreditWords
						amounts={[
							contract.lateFeeCents,
							contract.dropFees?.startCents ?? 0,
							contract.dropFees?.overdueCents ?? 0,
						]}
						text={words.description}
					/>
				}
				onConfirm={take}
				onOpenChange={setOpen}
				open={open}
				title={words.title}
			/>
		</div>
	);
}
