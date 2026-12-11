import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import { BackdropArt, FrameArt } from "./art";
import type { FlairContext } from "./flair-model";
import { ownerAttr, wornId } from "./flair-model";

/*
 * The hat drawings are a chunk of their own (hat-art.tsx): most players wear
 * none. The server still draws the hat, and the page keeps that hat while the
 * chunk loads; a hat drawn later in the browser appears once it has. It sits
 * over the avatar (absolute), so nothing moves either way.
 */
const HatArt = dynamic(() => import("./hat-art").then((m) => m.HatArt), {
	loading: () => null,
});

/**
 * Wraps an existing avatar (the site's `<Avatar>` and its fallback, passed as
 * children, not forked) and draws the player's backdrop behind it and their
 * frame and hat over it. All three are absolute, so nothing around the avatar
 * moves; a player with none of them gets their avatar back untouched.
 *
 * The backdrop comes first, so the avatar (positioned, like `<Avatar>`)
 * paints over it: it shows through a see-through picture (the in-game look)
 * and stays hidden behind a Steam picture.
 *
 * A worn hat is marked with `data-flair-hat`: the December Santa hat
 * (seasonal/santa-hat.tsx, inside the avatar) is hidden wherever the flair
 * hat is drawn, so nobody wears two hats (flair.css and flair-model.ts).
 *
 * `steamId` is the wearer: the "Show other players' flair" rule compares it
 * with the viewer's. `context` "list" keeps animated pieces still until the
 * row is hovered; "profile" plays them.
 */
export function PlayerAvatar({
	children,
	className,
	context = "list",
	flair,
	steamId,
}: {
	children: ReactNode;
	className?: string;
	context?: FlairContext;
	flair?: FlairLoadout | null;
	steamId?: string | null;
}) {
	const backdrop = wornId(flair, "backdrop");
	const frame = wornId(flair, "frame");
	const hat = wornId(flair, "hat");
	if (!(backdrop || frame || hat)) {
		return children;
	}
	return (
		<span
			className={cn("flair-avatar", className)}
			data-flair-context={context}
			data-flair-hat={hat ? "" : undefined}
			data-flair-owner={ownerAttr(steamId)}
		>
			{backdrop ? <BackdropArt id={backdrop} /> : null}
			{children}
			{frame ? <FrameArt id={frame} /> : null}
			{hat ? <HatArt id={hat} /> : null}
		</span>
	);
}
