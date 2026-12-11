import type { Metadata, Route } from "next";
import Link from "next/link";

import { Logo } from "@/components/site/logo";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
	banned_user: "This account is banned.",
	steam_state_expired: "Your sign-in session expired. Please try again.",
	steam_state_mismatch: "Your sign-in session expired. Please try again.",
	steam_verification_failed: "Steam could not verify your sign-in.",
};

export default async function LoginPage({
	searchParams,
}: {
	searchParams: Promise<{ ban?: string; error?: string; callbackURL?: string }>;
}) {
	const { ban, error, callbackURL } = await searchParams;
	// Ban token from the refused Steam sign-in: lets /banned show this
	// player's own ban and take an appeal without a session.
	const bannedHref = ban
		? `/banned?${new URLSearchParams({ ban }).toString()}`
		: "/banned";
	const safeCallback =
		callbackURL?.startsWith("/") && !callbackURL.startsWith("//")
			? callbackURL
			: "/";
	return (
		// Centred in the window; on a short screen the card still clears the
		// top by the site's page top (24px on a phone, 40px from `md`).
		<main className="flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-6 md:py-10">
			<Link
				aria-label="titan home"
				className="focus-visible:ring-ring rounded-xl outline-none focus-visible:ring-2"
				href="/"
			>
				<Logo className="text-[4rem]" />
			</Link>
			<div className="w-full max-w-sm space-y-4 rounded-xl border p-6">
				<div className="space-y-1">
					<h1 className="text-lg font-semibold tracking-tight">Sign in</h1>
					<p className="text-muted-foreground text-sm">
						titan.tf uses your Steam account. We never see your password.
					</p>
				</div>
				{error ? (
					<p className="border-destructive/40 text-destructive rounded-md border px-3 py-2 text-sm">
						{ERRORS[error] ?? "Sign-in failed. Please try again."}
						{error === "banned_user" ? (
							<>
								{" "}
								<Link className="underline" href={bannedHref as Route}>
									Details and appeal
								</Link>
							</>
						) : null}
					</p>
				) : null}
				<SteamSignInButton
					callbackURL={safeCallback}
					className="w-full"
					size="lg"
				/>
				<p className="text-muted-foreground text-xs">
					By signing in you agree to the{" "}
					<Link className="underline" href="/terms">
						Terms
					</Link>
					,{" "}
					<Link className="underline" href="/privacy">
						Privacy Policy
					</Link>{" "}
					and{" "}
					<Link className="underline" href="/rules">
						Rules
					</Link>
					.
				</p>
			</div>
		</main>
	);
}
