"use client";

import type { OauthConsentInfo } from "@hype/contracts/oauth-apps";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";

import { authFetch } from "@/lib/auth-fetch";

const CONSENT_API = "/api/auth/oauth2/consent";

const FAILED =
	"That did not work. The request may be too old: go back to the app and try again.";

const NO_ANSWER =
	"Titan did not answer. Check your internet connection, then try again.";

/** Sends the answer; the provider says where to go next. */
async function answer(accept: boolean): Promise<string> {
	const response = await authFetch(CONSENT_API, {
		body: JSON.stringify({
			accept,
			// The signed request exactly as it came: a changed one is refused.
			oauth_query: window.location.search.slice(1),
		}),
		headers: { "Content-Type": "application/json" },
		method: "POST",
	}).catch(() => {
		throw new Error(NO_ANSWER);
	});
	const body = (await response.json().catch(() => null)) as {
		url?: unknown;
	} | null;
	if (!response.ok || typeof body?.url !== "string") {
		throw new Error(FAILED);
	}
	return body.url;
}

function Shared({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="flex items-center justify-between gap-4 py-2">
			<dt className="shrink-0 text-muted-foreground">{label}</dt>
			<dd className="min-w-0 break-words text-right">{children}</dd>
		</div>
	);
}

export function ConsentForm({
	info: { app, player },
	redirectHost,
	sharesProfile,
	websiteHost,
}: {
	info: OauthConsentInfo;
	redirectHost: string;
	/** The app asks for name and avatar too, not only who you are. */
	sharesProfile: boolean;
	websiteHost: string;
}) {
	const send = useMutation({
		mutationFn: answer,
		onSuccess: (url) => window.location.assign(url),
	});
	// Stays busy after the answer until the browser has left the page.
	const busy = send.isPending || send.isSuccess;
	return (
		<>
			<div className="space-y-1">
				<h1 className="break-words font-semibold text-lg tracking-tight">
					Sign in to {app.name} with Titan?
				</h1>
				<p className="text-muted-foreground text-sm">
					Made by{" "}
					{app.owner ? (
						<Link
							className="underline underline-offset-4"
							href={`/u/${app.owner.steamId}`}
						>
							{app.owner.name}
						</Link>
					) : (
						"a Titan player"
					)}
					{websiteHost ? (
						<>
							{" "}
							for <span className="break-all">{websiteHost}</span>
						</>
					) : null}
					. Titan does not run or check this app.
				</p>
			</div>
			<div>
				<h2 className="font-medium text-sm">It will receive</h2>
				<dl className="divide-y text-sm">
					{player.steamId ? (
						<Shared label="Steam ID">{player.steamId}</Shared>
					) : null}
					{sharesProfile ? (
						<>
							<Shared label="Name">{player.name}</Shared>
							<Shared label="Avatar">
								<Avatar className="size-8">
									{player.avatar ? (
										<AvatarImage alt="Your avatar" src={player.avatar} />
									) : null}
									<AvatarFallback>{[...player.name][0]}</AvatarFallback>
								</Avatar>
							</Shared>
						</>
					) : null}
					<Shared label="Account">Your Titan account number</Shared>
				</dl>
			</div>
			<p className="text-muted-foreground text-sm">
				It does not get your email, and it can't change, buy or trade anything
				for you. You can stop sharing in Settings, Connections.
			</p>
			{send.isError ? (
				<p className="text-destructive text-sm" role="alert">
					{send.error.message}
				</p>
			) : null}
			<div className="grid grid-cols-2 gap-2">
				<Button
					busy={busy}
					onClick={() => send.mutate(false)}
					variant="outline"
				>
					Cancel
				</Button>
				<Button
					busy={busy && send.variables === true}
					disabled={busy}
					onClick={() => send.mutate(true)}
				>
					Allow
				</Button>
			</div>
			<p className="text-center text-muted-foreground text-xs">
				You go to <span className="break-all">{redirectHost}</span> next.
			</p>
		</>
	);
}
