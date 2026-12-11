"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import type { RecoveryActions } from "./lost-phone";
import type { PreviewState } from "./sample-two-step";
import {
	PREVIEW_STATES,
	SAMPLE_CODE,
	SAMPLE_PLAYER,
	SAMPLE_SETUP,
} from "./sample-two-step";
import { SignInStep } from "./sign-in-step";
import type { VerifyFailure, VerifyRequest } from "./types";

/** The strip on top of the preview: pick a state, and what the sample accepts. */
export function PreviewBar({ state }: { state: PreviewState }) {
	return (
		<div className="bg-tint space-y-2 px-4 py-3 text-xs md:px-6">
			<nav aria-label="Preview states" className="flex flex-wrap gap-1.5">
				{PREVIEW_STATES.map((s) => (
					<Link
						aria-current={s.id === state ? "page" : undefined}
						className={cn(
							"rounded-full px-2.5 py-1",
							s.id === state
								? "bg-foreground text-background font-medium"
								: "bg-tint text-muted-foreground hover:text-foreground"
						)}
						href={`/two-step-preview?state=${s.id}` as Route}
						key={s.id}
					>
						{s.label}
					</Link>
				))}
			</nav>
			<p className="text-muted-foreground">
				Design preview on sample data. The code{" "}
				<span className="font-semibold tabular-nums">{SAMPLE_CODE}</span> is
				right, any other is wrong, five wrong codes lock for 15 minutes. Backup
				code: {SAMPLE_SETUP.backupCodes[0]}. The QR code is a made-up pattern
				and does not scan.
			</p>
		</div>
	);
}

/** The sign-in step with the sample server behind it. */
export function PreviewSignIn({
	now,
	recovery,
	verify,
}: {
	now: number;
	recovery: RecoveryActions;
	verify: (request: VerifyRequest) => Promise<VerifyFailure | null>;
}) {
	const [failure, setFailure] = useState<VerifyFailure | null>(null);
	const [pending, setPending] = useState(false);
	const [done, setDone] = useState<string | null>(null);
	if (done) {
		return (
			<div className="flex min-h-[60svh] flex-col items-center justify-center gap-3 px-4 text-center">
				<p className="font-display text-3xl font-extrabold uppercase">{done}</p>
				<p className="text-muted-foreground text-sm">The sample ends here.</p>
				<Button onClick={() => setDone(null)} variant="outline">
					Show the step again
				</Button>
			</div>
		);
	}
	return (
		<>
			<SignInStep
				failure={failure}
				now={now}
				onRestart={() => setFailure(null)}
				onSignOut={() => setDone("Signed out")}
				onVerify={(request) => {
					setPending(true);
					verify(request)
						.then((refused) => {
							setFailure(refused);
							if (!refused) {
								setDone(
									request.rememberDevice
										? "Signed in, device remembered"
										: "Signed in"
								);
							}
						})
						.finally(() => setPending(false));
				}}
				pending={pending}
				player={SAMPLE_PLAYER}
				recovery={recovery}
			/>
			<p className="pb-6 text-center">
				<Button
					onClick={() => setFailure({ code: "INVALID_TWO_FACTOR_COOKIE" })}
					size="xs"
					variant="ghost"
				>
					Sample: let the step run out
				</Button>
			</p>
		</>
	);
}
