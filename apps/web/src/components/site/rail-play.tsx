"use client";

import { cn } from "@hype/ui/lib/utils";
import { ZapIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";

import { isActivePath, PLAY_HREF } from "@/config/nav";
import { IntentLink } from "./intent-link";
import { usePlayCounts } from "./play-counts";

/** Counts longer than this are drawn smaller, so they fit beside "Play". */
const LONG_COUNTS = 22;

/** The label fades in with the last rows of the menu. */
const LATE = { "--i": 6 } as CSSProperties;

/**
 * The rail's one filled button, for everyone: Play opens the server list.
 * The same lightning as the raised centre button of the phone bar
 * (bottom-tabs.tsx), so both say "go play" with one sign. On the server list
 * the bolt fills in, as the phone's does. The label takes the accent's own
 * ink (`--brand-foreground`): dark on Titan blue, white on the deep accents,
 * so it passes AA on every one. It is always there, also while no game
 * server is listed: /servers then opens on the lobby's "no game server is
 * up" panel with Start a server, not a 404.
 *
 * Beside "Play" it says how many people are around (titan#1560). They come in
 * after the button, which keeps its size and the place of "Play"; when they
 * can't be read it just says "Play". The closed rail has them in the tooltip.
 */
export function RailPlay({ onNavigate }: { onNavigate?: () => void }) {
	const pathname = usePathname();
	const active = isActivePath(pathname, PLAY_HREF);
	const { full, short } = usePlayCounts();
	const name = full ? `Play ${full}` : "Play";
	return (
		<IntentLink
			aria-current={active ? "page" : undefined}
			aria-label={name}
			className="group flex h-12 w-full items-center rounded-full bg-brand font-bold text-[17px] text-brand-foreground outline-none transition-colors hover:bg-brand/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
			data-quiet-play=""
			href={PLAY_HREF}
			onClick={onNavigate}
			title={name}
		>
			<span
				aria-hidden="true"
				className="grid size-12 shrink-0 place-items-center"
			>
				<ZapIcon
					className={cn(
						"size-5 transition-transform duration-200 group-hover:-rotate-12 group-active:scale-90",
						active && "fill-current"
					)}
					strokeWidth={active ? 2.4 : 2.2}
				/>
			</span>
			<span
				className="rail-label flex min-w-0 flex-1 items-baseline gap-1.5 pr-3"
				style={LATE}
			>
				<span className="shrink-0">Play</span>
				{short ? (
					<span
						className={cn(
							"truncate font-medium tabular-nums",
							short.length > LONG_COUNTS ? "text-[11px]" : "text-[13px]"
						)}
					>
						{short}
					</span>
				) : null}
			</span>
		</IntentLink>
	);
}
