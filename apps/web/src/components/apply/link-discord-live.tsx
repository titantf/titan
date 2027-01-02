"use client";

import { Button } from "@hype/ui/components/button";

import {
	useLinkAccount,
	useLinkErrorToast,
} from "@/components/core/link-account";

/** The button itself: link-discord-button.tsx loads it. */
export function LinkDiscordLive() {
	const link = useLinkAccount("discord");
	useLinkErrorToast();
	return (
		<Button
			busy={link.isPending}
			className="mt-1"
			onClick={() => link.mutate()}
			size="sm"
			type="button"
			variant="outline"
		>
			Link Discord
		</Button>
	);
}
