"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AuthHeading } from "@/components/site/auth-shell";
import {
	type EmailLinkResult,
	readEmailLink,
	redeemEmailLink,
} from "@/lib/email-link";

type State =
	| { kind: "reading" }
	| { kind: "ready"; error?: string; token: string }
	| { kind: "signing-in"; token: string }
	| { kind: "failed"; result: EmailLinkResult };

const NO_TOKEN: EmailLinkResult = { code: "INVALID_LINK", ok: false };

/**
 * Reads the token from the fragment, drops it from the address bar (and so
 * from history), and signs in only on a click: mail scanners that open the
 * link sign nobody in and do not use it up. Then on to the page the link names.
 */
export function LinkSignIn() {
	const [state, setState] = useState<State>({ kind: "reading" });
	const [returnTo, setReturnTo] = useState<string>();

	useEffect(() => {
		const link = readEmailLink(window.location.hash);
		if (window.location.hash) {
			setReturnTo(link.returnTo);
			window.history.replaceState(
				window.history.state,
				"",
				window.location.pathname
			);
		}
		setState(
			link.token
				? { kind: "ready", token: link.token }
				: { kind: "failed", result: NO_TOKEN }
		);
	}, []);

	if (state.kind === "failed") {
		return <Failed result={state.result} returnTo={returnTo} />;
	}
	const busy = state.kind !== "ready";
	const error = state.kind === "ready" ? state.error : undefined;
	return (
		<>
			<AuthHeading title="Sign in with your link">
				This signs this browser in to the Titan account the email was sent for.
				You can sign it out any time in Settings → Sessions.
			</AuthHeading>
			{error ? (
				<p className="text-destructive text-sm" role="alert">
					{error}
				</p>
			) : null}
			<Button
				busy={busy}
				className="w-full"
				onClick={async () => {
					if (state.kind !== "ready") {
						return;
					}
					setState({ kind: "signing-in", token: state.token });
					const result = await redeemEmailLink(state.token);
					if (result.ok) {
						// A full load, so every part of the site sees the new session.
						window.location.replace(returnTo ?? "/");
						return;
					}
					setState(
						// The link is still good: keep it, it is nowhere else.
						result.tryAgain
							? {
									error: result.message ?? "Titan did not answer. Try again.",
									kind: "ready",
									token: state.token,
								}
							: { kind: "failed", result }
					);
				}}
				size="lg"
			>
				{state.kind === "signing-in" ? "Signing in…" : "Sign in"}
			</Button>
		</>
	);
}

function Failed({
	result,
	returnTo,
}: {
	result: EmailLinkResult;
	returnTo: string | undefined;
}) {
	const signInHref = returnTo
		? `/login?callbackURL=${encodeURIComponent(returnTo)}`
		: "/login";
	const banned = result.code === "BANNED_USER";
	const bannedHref = result.ban
		? `/banned?${new URLSearchParams({ ban: result.ban }).toString()}`
		: "/banned";
	let message =
		result.message ?? "This sign-in link expired or was already used.";
	if (result.code === "INVALID_LINK") {
		message =
			"This sign-in link expired or was already used. Ask for a new one.";
	}
	const alertText = banned ? "This account is banned." : message;
	return (
		<>
			<div className="space-y-1">
				<h1 className="font-semibold text-lg tracking-tight">
					{banned ? "Account banned" : "Link not valid"}
				</h1>
				<p className="text-muted-foreground text-sm" role="alert">
					{alertText}
				</p>
			</div>
			{banned ? (
				<Link
					className={buttonVariants({ className: "w-full", size: "lg" })}
					href={bannedHref as Route}
				>
					Details and appeal
				</Link>
			) : (
				<Link
					className={buttonVariants({ className: "w-full", size: "lg" })}
					href={signInHref as Route}
				>
					Back to sign in
				</Link>
			)}
		</>
	);
}
