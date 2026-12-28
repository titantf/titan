import type { TitanLook } from "@hype/contracts/avatar-look";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { optionalPart } from "@/lib/optional-part";

import { BackdropArt, FrameArt, TeamWall } from "./art";
import { type FlairContext, ownerAttr, wornId } from "./flair-model";
import { UnusualArt } from "./unusual-art";

/*
 * The hat drawings are a chunk of their own (hat-art.tsx): most players wear
 * none. The server still draws the hat, and the page keeps that hat while the
 * chunk loads; a hat drawn later in the browser appears once it has. It sits
 * over the avatar (absolute), so nothing moves either way.
 */
const HatArt = dynamic(
	() => optionalPart(import("./hat-art").then((m) => m.HatArt)),
	{
		loading: () => null,
	}
);

/**
 * Wraps an existing avatar (the site's `<Avatar>` and its fallback, passed as
 * children, not forked) and draws the player's backdrop behind it and their
 * Unusual effect, frame and hat over it. All are absolute, so nothing around
 * the avatar moves; a player with none of them gets their avatar back
 * untouched.
 *
 * The backdrop comes first, so the avatar (positioned, like `<Avatar>`)
 * paints over it: it shows through a see-through picture (the in-game look)
 * and stays hidden behind a Steam picture.
 *
 * `look` is that see-through picture (./player-picture.tsx): it always stands
 * on something, on its team's wall when no backdrop is worn or others' flair
 * is hidden. Until the flair is read, the backdrop named in the picture's
 * address is drawn.
 *
 * `steamId` is the wearer: the "Show other players' flair" rule compares it
 * with the viewer's. Everything that moves plays while it is on screen
 * (#1996); `context` "list" plays the effect from a small film that all its
 * wearers share, "profile" plays the effect itself.
 */
export function PlayerAvatar({
	children,
	className,
	context = "list",
	flair,
	look,
	steamId,
}: {
	children: ReactNode;
	className?: string;
	context?: FlairContext;
	flair?: FlairLoadout | null;
	look?: TitanLook | null;
	steamId?: string | null;
}) {
	const backdrop =
		flair === undefined ? look?.backdrop : wornId(flair, "backdrop");
	const frame = wornId(flair, "frame");
	const hat = wornId(flair, "hat");
	const unusual = flair?.unusual;
	if (!(look || backdrop || frame || hat || unusual)) {
		return children;
	}
	return (
		<span
			className={cn("flair-avatar", className)}
			data-flair-context={context}
			data-flair-owner={ownerAttr(steamId)}
		>
			{look ? <TeamWall team={look.team} /> : null}
			{backdrop ? <BackdropArt id={backdrop} /> : null}
			{children}
			{unusual ? <UnusualArt context={context} id={unusual} /> : null}
			{frame ? <FrameArt id={frame} /> : null}
			{hat ? <HatArt id={hat} /> : null}
		</span>
	);
}
