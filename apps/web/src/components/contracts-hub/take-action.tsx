"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { SignInLink } from "@/components/site/sign-in-link";

import type { DisplayState } from "./hub-model";
import { takenAtOnce, takeWords } from "./take-words";
import type { HubActions, HubContract } from "./types";

/** A visitor's button: sign in, and come back to this tab with its filters. */
function SignInToTake({ compact, words }: { compact: boolean; words: string }) {
	const text = compact ? "Sign in" : words;
	const pathname = usePathname() || "/contracts";
	return (
		<SignInLink
			aria-label={words}
			callbackURL={pathname}
			className={cn(
				buttonVariants({ size: compact ? "sm" : "lg", variant: "outline" }),
				// A narrow card wraps the words instead of running over the edge.
				!compact && "h-auto min-h-9 w-full whitespace-normal py-2 text-center"
			)}
		>
			{text}
		</SignInLink>
	);
}

/** Said instead of the button while every place is taken. */
function FullNote({ compact, words }: { compact: boolean; words: string }) {
	return compact ? (
		<p className="text-muted-foreground text-xs" title={words}>
			Places full
		</p>
	) : (
		<p className="text-muted-foreground text-sm">{words}</p>
	);
}

/** The two sizes of the button: across a card, or small at the end of a row. */
const LOOK = {
	card: { box: "space-y-2", button: "w-full", size: "lg" },
	row: { box: "flex flex-col items-end gap-1", button: "", size: "sm" },
} as const;

/**
 * Take a job, side or class contract off the board. The confirm (a drawer on
 * a phone) says the entry fee, the time limit and what dropping costs first;
 * one that costs nothing either way is taken at once. A refusal is
 * shown under the card's button in the server's words; the hub that comes
 * back with it may lock the card, which then has its lock panel here.
 * `compact` is the small button of a row in the list view (#990).
 */
export function TakeAction({
	contract,
	state,
	signedIn,
	full,
	pending,
	onTake,
	compact = false,
}: {
	contract: HubContract;
	state: DisplayState;
	signedIn: boolean;
	/** Why no more can be taken now, or null while there is a free place. */
	full: string | null;
	pending: boolean;
	onTake: HubActions["onTake"];
	compact?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const words = takeWords(contract);
	if (!signedIn) {
		return state === "offered" ? (
			<SignInToTake compact={compact} words={words.signIn} />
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
	if (full) {
		return <FullNote compact={compact} words={full} />;
	}
	const look = compact ? LOOK.row : LOOK.card;
	const word = compact ? "Take" : words.button;
	const label = pending ? "Taking…" : word;
	const take = async () => {
		setError(await onTake(contract.id, contract.entryFee));
	};
	return (
		<div className={look.box}>
			<Button
				aria-label={compact ? `Take ${contract.name}` : undefined}
				busy={pending}
				className={look.button}
				onClick={() => {
					setError(null);
					if (takenAtOnce(contract)) {
						take();
					} else {
						setOpen(true);
					}
				}}
				size={look.size}
				variant="outline"
			>
				{label}
			</Button>
			{refusal}
			<ConfirmDialog
				confirmLabel={words.confirm}
				description={words.description}
				onConfirm={take}
				onOpenChange={setOpen}
				open={open}
				title={words.title}
			/>
		</div>
	);
}
