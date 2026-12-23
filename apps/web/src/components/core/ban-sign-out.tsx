"use client";

import { Button } from "@hype/ui/components/button";
import { useState } from "react";

import { toast } from "@/lib/toast";

/**
 * Sign out from the ban page (#835): a banned account keeps its session, so
 * it can leave it here. A full page load afterwards, as the account menu's
 * sign-out does: nothing of the account stays in memory.
 */
export function BanSignOut() {
	const [pending, setPending] = useState(false);
	const signOut = async () => {
		setPending(true);
		let signedOut = false;
		try {
			// Loaded on demand: keeps better-auth out of the page's first load.
			const { authClient } = await import("@/lib/auth-client");
			const { error } = await authClient.signOut();
			signedOut = !error;
			if (signedOut) {
				const { dropPushOnSignOut } = await import("@/lib/browser-push");
				await dropPushOnSignOut();
			}
		} catch {
			signedOut = false;
		}
		if (signedOut) {
			window.location.assign("/");
			return;
		}
		setPending(false);
		toast.error("Could not sign out. Check your connection and try again.");
	};
	return (
		<Button disabled={pending} onClick={signOut} size="sm" variant="outline">
			{pending ? "Signing out…" : "Sign out"}
		</Button>
	);
}
