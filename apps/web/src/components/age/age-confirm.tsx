"use client";

import { AGE_NEEDS_FULL_SIGN_IN_CODE } from "@hype/contracts/age";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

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

function Frame({ children }: { children: React.ReactNode }) {
	return (
		<div className="flex min-h-svh items-center justify-center p-4">
			<Card className="w-full max-w-md">{children}</Card>
		</div>
	);
}

/** "You can't use titan": shown after "under 16", and to such an account signing in again. */
function Restricted() {
	useEffect(() => {
		signOutHere().catch(() => undefined);
	}, []);
	return (
		<Frame>
			<CardHeader>
				<CardTitle>You can't use Titan</CardTitle>
				<CardDescription>
					Titan is for players aged 16 and older, so we signed you out. Your
					account and everything in it are kept.
				</CardDescription>
			</CardHeader>
			<CardFooter>
				<Button onClick={() => window.location.assign("/")}>Go to home</Button>
			</CardFooter>
		</Frame>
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
		<Frame>
			<CardHeader>
				<CardTitle>Sign in with Steam first</CardTitle>
				<CardDescription>
					You are signed in from the game, which gives limited access. To tell
					us you are under 16, sign in with Steam here, then answer again.
				</CardDescription>
			</CardHeader>
			<CardFooter className="flex-wrap gap-2">
				<Button disabled={pending} onClick={signIn}>
					{FULL_SIGN_IN_LABEL}
				</Button>
				<Button disabled={pending} onClick={onBack} variant="outline">
					Back
				</Button>
			</CardFooter>
		</Frame>
	);
}

/**
 * The 16+ confirmation (components/age/age-gate.tsx decides when): one
 * answer, stored with its time on the account. "Under 16" signs the player
 * out everywhere and flags the account for staff.
 */
export function AgeConfirm({
	onRestricted,
	restricted,
}: {
	onRestricted: () => void;
	restricted: boolean;
}) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [needsSignIn, setNeedsSignIn] = useState(false);

	if (restricted) {
		return <Restricted />;
	}
	if (needsSignIn) {
		return <NeedsFullSignIn onBack={() => setNeedsSignIn(false)} />;
	}

	async function answer(value: "16plus" | "under16") {
		setPending(true);
		setError(null);
		try {
			const res = await sendAgeAnswer(value);
			if (res.signedOut) {
				onRestricted();
				return;
			}
			queryClient.setQueryData<Me | null>(ME_QUERY_KEY, (me) =>
				me ? { ...me, age: res.age } : me
			);
			// Server-rendered parts of the page were read before the answer.
			router.refresh();
		} catch (e) {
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
		<Frame>
			<CardHeader>
				<CardTitle>Confirm your age</CardTitle>
				<CardDescription>
					Titan is for players aged 16 and older.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3 text-sm">
				<p>
					By continuing you confirm that you are 16 or older and agree to the{" "}
					<Link className="underline underline-offset-2" href="/terms">
						Terms of Service
					</Link>
					.
				</p>
				{error ? (
					<p className="text-destructive" role="alert">
						{error}
					</p>
				) : null}
			</CardContent>
			<CardFooter className="flex-wrap gap-2">
				<Button disabled={pending} onClick={() => answer("16plus")}>
					Confirm I'm 16 or older
				</Button>
				<Button
					disabled={pending}
					onClick={() => answer("under16")}
					variant="outline"
				>
					I'm under 16
				</Button>
			</CardFooter>
		</Frame>
	);
}
