"use client";

import { Button } from "@hype/ui/components/button";

import {
	useLinkAccount,
	useLinkErrorToast,
} from "@/components/core/link-account";

/**
 * Links Discord from the checklist and comes back to it (#1525). The form's
 * answers wait in this tab's draft (./use-application-draft.ts).
 */
export function LinkDiscordButton() {
	const link = useLinkAccount("discord");
	useLinkErrorToast();
	return (
		<Button
			className="mt-1"
			disabled={link.isPending}
			onClick={() => link.mutate()}
			size="sm"
			type="button"
			variant="outline"
		>
			Link Discord
		</Button>
	);
}
