/**
 * Two small pictures of the game for the kinds that do not live in chat:
 * the target HUD a teammate sees with a Hud Title, and the Death Card on the
 * killer's screen. Both are centred HUD text, as `titan-hud` draws them
 * (`target.sp`, `item-cards.sp`). Drawn once here; always dark, like the
 * game. No hooks: they render on the server too.
 */
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { GAME_BACKDROP, GAME_CAPTION, GAME_TEXT } from "./tf2-chat";

function Scene({
	caption,
	children,
}: {
	caption: string;
	children: ReactNode;
}) {
	return (
		<figure className={GAME_BACKDROP}>
			<figcaption className={GAME_CAPTION}>{caption}</figcaption>
			<div
				className={cn(
					"flex min-h-36 flex-col items-center justify-center gap-1 px-2 py-4 text-center",
					GAME_TEXT
				)}
			>
				{children}
			</div>
		</figure>
	);
}

/** The crosshair in the middle of the screen. */
function Crosshair() {
	return (
		<span aria-hidden className="relative mb-2 block size-4 opacity-80">
			<span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-white/80" />
			<span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white/80" />
		</span>
	);
}

/** Text the player has not typed yet: a faint stand-in. */
const Empty = ({ children }: { children: ReactNode }) => (
	<span className="text-white/40">{children}</span>
);

/**
 * A teammate aims at the holder: under the crosshair the Hud Title in its
 * colour, then the target HUD (a sample level) and the name.
 */
export function TargetHud({
	color,
	name,
	title,
}: {
	/** CSS colour of the title. */
	color: string;
	name: string;
	title: string;
}) {
	return (
		<Scene caption="When a teammate aims at you">
			<Crosshair />
			<p className="max-w-full break-words" style={{ color }}>
				{title || <Empty>Your title</Empty>}
			</p>
			<p className="text-white">Level 42</p>
			<p className="max-w-full truncate text-[13px] text-white/75">{name}</p>
		</Scene>
	);
}

/**
 * The card on the killer's screen: the holder's name, then the quote in
 * quotation marks, both in the card's colour.
 */
export function DeathCard({
	color,
	name,
	quote,
}: {
	/** CSS colour of the card. */
	color: string;
	name: string;
	quote: string;
}) {
	return (
		<Scene caption="On the screen of the player who kills you">
			<div className="max-w-full space-y-0.5" style={{ color }}>
				<p className="truncate">{name}</p>
				<p className="break-words">
					{quote ? `"${quote}"` : <Empty>{'"Your quote"'}</Empty>}
				</p>
			</div>
		</Scene>
	);
}
