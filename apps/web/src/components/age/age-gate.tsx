"use client";

import { isAgeConfirmed } from "@hype/contracts/age";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";

import { useMe } from "@/hooks/use-me";

// Its own chunk: only a signed-in player without the 16+ answer loads it.
const AgeConfirm = dynamic(() =>
	import("./age-confirm").then((m) => m.AgeConfirm)
);

/** Pages a player can read before answering: what they agree to. */
const READABLE = ["/terms", "/privacy", "/rules"];

const readable = (pathname: string) =>
	READABLE.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/**
 * The 16+ confirmation before anything else: a signed-in player without the
 * answer (a new account, or one a game server created, on its first web
 * visit) sees only the confirmation, in place of every page but the Terms,
 * Privacy and Rules. The API refuses everything else for them anyway
 * (apps/server lib/age-gate.ts). After "under 16" the player is signed out
 * and the explanation stays until they leave it.
 *
 * The question also stays while an answer is on its way (`answering`), until
 * the page read again with that answer is there: the page behind it was read
 * before, so what it holds is the API's refusal (#3455).
 */
export function AgeGate({ children }: { children: ReactNode }) {
	const { data: me } = useMe();
	const pathname = usePathname();
	const [restricted, setRestricted] = useState(false);
	const [answering, setAnswering] = useState(false);
	const bracket = me?.age?.bracket ?? null;
	if (restricted || bracket === "under16") {
		return (
			<AgeConfirm
				answering={answering}
				onAnswering={setAnswering}
				onRestricted={() => setRestricted(true)}
				restricted
			/>
		);
	}
	if (answering || (me && !isAgeConfirmed(bracket) && !readable(pathname))) {
		return (
			<AgeConfirm
				answering={answering}
				onAnswering={setAnswering}
				onRestricted={() => setRestricted(true)}
				restricted={false}
			/>
		);
	}
	return children;
}
