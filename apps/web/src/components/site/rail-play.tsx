"use client";

import { cn } from "@hype/ui/lib/utils";
import { ZapIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";

import { isActivePath, PLAY_HREF } from "@/config/nav";
import { useSectionOpen } from "@/hooks/use-feature-switches";

/** The label fades in with the last rows of the menu. */
const LATE = { "--i": 6 } as CSSProperties;

/**
 * The rail's one filled button, for everyone: Play opens the server list.
 * The same lightning as the raised centre button of the phone bar
 * (bottom-tabs.tsx), so both say "go play" with one sign. On the server list
 * the bolt fills in, as the phone's does. The label takes the accent's own
 * ink (`--brand-foreground`): dark on Titan blue, white on the deep accents,
 * so it passes AA on every one. While no game server is registered the
 * server list is a 404 and there is nothing to play on, so there is no Play
 * button at all; the first registered server brings it back.
 */
export function RailPlay({ onNavigate }: { onNavigate?: () => void }) {
	const pathname = usePathname();
	const open = useSectionOpen(PLAY_HREF);
	if (!open) {
		return null;
	}
	const active = isActivePath(pathname, PLAY_HREF);
	return (
		<Link
			aria-current={active ? "page" : undefined}
			className="group bg-brand text-brand-foreground hover:bg-brand/90 focus-visible:ring-ring focus-visible:ring-offset-background flex h-12 w-full items-center rounded-full text-[17px] font-bold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
			data-quiet-play=""
			href={PLAY_HREF}
			onClick={onNavigate}
			title="Play"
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
			<span className="rail-label" style={LATE}>
				Play
			</span>
		</Link>
	);
}
