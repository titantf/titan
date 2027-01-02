"use client";

import { Button } from "@hype/ui/components/button";
import dynamic from "next/dynamic";

/** What stands there while the code loads. */
const Waiting = () => (
	<Button className="mt-1" disabled size="sm" type="button" variant="outline">
		Link Discord
	</Button>
);

/**
 * Links Discord from the checklist and comes back to it (#1525). The form's
 * answers wait in this tab's draft (./use-application-draft.ts).
 *
 * A chunk of its own: every profile has the checklist in its first load, and
 * only its owner without Discord sees the button
 * (scripts/webperf/bundle-budget.ts).
 */
export const LinkDiscordButton = dynamic(
	() => import("./link-discord-live").then((m) => m.LinkDiscordLive),
	{ loading: Waiting }
);
