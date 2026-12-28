"use client";

import { AGE_NEEDS_FULL_SIGN_IN_CODE } from "@hype/contracts/age";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";

import { AuthHeading, AuthShell } from "@/components/site/auth-shell";
import { sendAgeAnswer } from "@/lib/age-answer";
import { ApiError, errorMessage } from "@/lib/api-client";
import { continueWithSteam, FULL_SIGN_IN_LABEL } from "@/lib/full-sign-in";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { Me } from "@/lib/types";

/** Ends this browser's session; the server already ended it after "under 16". */
async function signOutHere() {
	try {
		const { authClient } = await import("@/lib/auth-client");
		await authClient.signOut();
		const { dropPushOnSignOut } = await import("@/lib/browser-push");
		await dropPushOnSignOut();
	} catch {
		// The session is gone on the server either way.
	}
}

/** "You can't use titan": shown after "under 16", and to such an account signing in again. */
function Restricted() {
	useEffect(() => {
		signOutHere().catch(() => undefined);
	}, []);
	return (
		<AuthShell>
			<AuthHeading title="You can't use Titan">
				Titan is for players aged 16 and older, so we signed you out. Your
				account and everything in it are kept.
			</AuthHeading>
			<Button
				className="w-full"
				onClick={() => window.location.assign("/")}
				size="lg"
			>
				Go to home
			</Button>
		</AuthShell>
	);
}

/**
 * "Under 16" from the limited in-game sign-in (#481): the server refuses it,
 * since that answer is final and ends every session.
 */
function NeedsFullSignIn({ onBack }: { onBack: () => void }) {
	const [pending, setPending] = useState(false);
	function signIn() {
		setPending(true);
		continueWithSteam();
	}
	return (
		<AuthShell>
			<AuthHeading title="Sign in with Steam first">
				You are signed in from the game, which gives limited access. To tell us
				you are under 16, sign in with Steam here, then answer again.
			</AuthHeading>
			<div className="grid gap-2">
				<Button busy={pending} onClick={signIn} size="lg">
					{FULL_SIGN_IN_LABEL}
				</Button>
				<Button busy={pending} onClick={onBack} size="lg" variant="outline">
					Back
				</Button>
			</div>
		</AuthShell>
	);
}

/**
 * The 16+ confirmation (components/age/age-gate.tsx decides when): one
 * answer, stored with its time on the account. "Under 16" signs the player
 * out everywhere and flags the account for staff.
 */
export function AgeConfirm({
	answering,
	onAnswering,
	onRestricted,
	restricted,
}: {
	/** An answer is on its way, or the page is being read again with it. */
	answering: boolean;
	/** False again only when the page may show: the gate opens on it. */
	onAnswering: (answering: boolean) => void;
	onRestricted: () => void;
	restricted: boolean;
}) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const [needsSignIn, setNeedsSignIn] = useState(false);

	if (restricted) {
		return <Restricted />;
	}
	if (needsSignIn) {
		return <NeedsFullSignIn onBack={() => setNeedsSignIn(false)} />;
	}

	async function answer(value: "16plus" | "under16") {
		onAnswering(true);
		setError(null);
		try {
			const res = await sendAgeAnswer(value);
			if (res.signedOut) {
				onRestricted();
				onAnswering(false);
				return;
			}
			queryClient.setQueryData<Me | null>(ME_QUERY_KEY, (me) =>
				me ? { ...me, age: res.age } : me
			);
			// The page was read before the answer, so it holds the API's refusal,
			// and an error screen that caught that would not leave on a refresh.
			// In one transition the gate opens on the page read again (#3455).
			startTransition(() => {
				router.refresh();
				onAnswering(false);
			});
		} catch (e) {
			onAnswering(false);
			if (e instanceof ApiError && e.code === AGE_NEEDS_FULL_SIGN_IN_CODE) {
				setNeedsSignIn(true);
				return;
			}
			setError(errorMessage(e));
		}
	}

	return (
		<AuthShell>
			<AuthHeading title="Confirm your age">
				Titan is for players aged 16 and older.
			</AuthHeading>
			{error ? (
				<p
					className="rounded-md bg-destructive/10 px-3 py-2 text-destructive text-sm"
					role="alert"
				>
					{error}
				</p>
			) : null}
			<div className="grid gap-2">
				<Button busy={answering} onClick={() => answer("16plus")} size="lg">
					Confirm I'm 16 or older
				</Button>
				<Button
					busy={answering}
					onClick={() => answer("under16")}
					size="lg"
					variant="outline"
				>
					I'm under 16
				</Button>
			</div>
			<p className="text-muted-foreground text-xs">
				By continuing you confirm that you are 16 or older and agree to the{" "}
				<Link className="underline" href="/terms">
					Terms of Service
				</Link>
				.
			</p>
		</AuthShell>
	);
}
