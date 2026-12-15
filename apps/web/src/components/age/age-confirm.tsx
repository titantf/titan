"use client";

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
import { errorMessage } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { Me } from "@/lib/types";

/** Ends this browser's session; the server already ended it after "under 16". */
async function signOutHere() {
	try {
		const { authClient } = await import("@/lib/auth-client");
		await authClient.signOut();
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
					titan is for players aged 16 and older, so we signed you out. Your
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

	if (restricted) {
		return <Restricted />;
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
					titan is for players aged 16 and older.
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
