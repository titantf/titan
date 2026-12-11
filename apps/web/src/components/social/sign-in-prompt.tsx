"use client";

import { usePathname } from "next/navigation";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

export function SignInPrompt({ action }: { action: string }) {
	const pathname = usePathname();
	return (
		<div className="bg-muted/60 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3">
			<span className="text-muted-foreground text-sm">
				Sign in with Steam to {action}.
			</span>
			<SteamSignInButton callbackURL={pathname} />
		</div>
	);
}
