"use client";

import {
	AGE_NEEDS_FULL_SIGN_IN_CODE,
	type AgeStatus,
} from "@hype/contracts/age";
import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import { useState } from "react";

import { sendAgeAnswer } from "@/lib/age-answer";
import { ApiError, errorMessage } from "@/lib/api-client";
import { continueWithSteam, FULL_SIGN_IN_LABEL } from "@/lib/full-sign-in";

/** Where each game shows how its results are drawn (the provably fair pages). */
const FAIRNESS = [
	{ href: "/arcade/breakthesafe/fair", name: "Break the Safe" },
	{ href: "/arcade/lottery/fair", name: "Lottery" },
	{ href: "/arcade/coinflips/fair", name: "Coinflips" },
	{ href: "/arcade/jackpot/fair", name: "Jackpot" },
] as const;

export type AdultGateFor = "arcade" | "checkout";

const WHAT: Record<AdultGateFor, string> = {
	arcade: "The arcade, its games and chests are for players aged 18 and older.",
	checkout: "Card payments are for players aged 18 and older.",
};

/** The odds, where the gate is: each game's own chance line and fairness page. */
function Odds({ onNavigate }: { onNavigate?: () => void }) {
	return (
		<p className="text-muted-foreground">
			Each game shows your chance of winning before you play. How results are
			drawn:{" "}
			{FAIRNESS.map((f, i) => (
				<span key={f.href}>
					{i > 0 ? ", " : null}
					<Link
						className="underline underline-offset-2"
						href={f.href}
						onClick={onNavigate}
					>
						{f.name}
					</Link>
				</span>
			))}
			.
		</p>
	);
}

/**
 * The 18+ question, asked once before the first game, chest or card payment
 * (the answer is stored on the account; apps/server lib/age-gate.ts checks it
 * on every play, open and buy). `onAnswered` gets the stored answer.
 */
export function AdultGateBody({
	for: what,
	onAnswered,
	onNavigate,
}: {
	for: AdultGateFor;
	onAnswered: (age: AgeStatus) => void;
	onNavigate?: () => void;
}) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [needsSignIn, setNeedsSignIn] = useState(false);

	if (needsSignIn) {
		return (
			<div className="space-y-4 text-sm">
				<p>
					You are signed in from the game, which gives limited access. To answer
					this, sign in with Steam here, then answer again.
				</p>
				<div className="flex flex-wrap gap-2">
					<Button
						disabled={pending}
						onClick={() => {
							setPending(true);
							continueWithSteam();
						}}
					>
						{FULL_SIGN_IN_LABEL}
					</Button>
					<Button
						disabled={pending}
						onClick={() => setNeedsSignIn(false)}
						variant="outline"
					>
						Back
					</Button>
				</div>
			</div>
		);
	}

	async function answer(value: "18plus" | "under18") {
		setPending(true);
		setError(null);
		try {
			onAnswered((await sendAgeAnswer(value)).age);
		} catch (e) {
			// The limited in-game sign-in may only confirm 16+ (#481).
			if (e instanceof ApiError && e.code === AGE_NEEDS_FULL_SIGN_IN_CODE) {
				setNeedsSignIn(true);
				return;
			}
			setError(errorMessage(e));
		} finally {
			setPending(false);
		}
	}

	return (
		<div className="space-y-4 text-sm">
			<p>{WHAT[what]} Your answer is saved on your account.</p>
			{what === "arcade" ? <Odds onNavigate={onNavigate} /> : null}
			{error ? (
				<p className="text-destructive" role="alert">
					{error}
				</p>
			) : null}
			<div className="flex flex-wrap gap-2">
				<Button disabled={pending} onClick={() => answer("18plus")}>
					Confirm I'm 18 or older
				</Button>
				<Button
					disabled={pending}
					onClick={() => answer("under18")}
					variant="outline"
				>
					I'm under 18
				</Button>
			</div>
		</div>
	);
}
