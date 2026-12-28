"use client";

/* Keeps the player's own Titan 3D avatar in the pose they wear (#1969). The
   server says when it is not (`Me.avatarDue`): they put a pose on or took one
   off, or wore one before avatars had poses. This browser then draws it again,
   without a press. What draws loads only then, so the shell stays light. */

import dynamic from "next/dynamic";

import { useMe } from "@/hooks/use-me";
import { optionalPart } from "@/lib/optional-part";

const AvatarRedrawRun = dynamic(
	() =>
		optionalPart(import("./avatar-redraw-run").then((m) => m.AvatarRedrawRun)),
	{ ssr: false }
);

export function AvatarRedraw() {
	const { data: me } = useMe();
	const due = me?.avatarDue;
	const steamId = me?.user.steamId;
	// A sign-in from the game may not change the account.
	return due && steamId && !me.inGame && !me.ban ? (
		<AvatarRedrawRun act={due.act} steamId={steamId} />
	) : null;
}
