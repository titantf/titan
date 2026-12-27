"use client";

import type { ServerQueueMatch } from "@hype/contracts/server-queue";
import { Button } from "@hype/ui/components/button";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { useInGame } from "@/hooks/use-in-game";
import { useNow } from "@/hooks/use-now";
import { useServerNow } from "@/hooks/use-server-now";
import { platform } from "@/lib/platform";

import { announceJoin } from "../announce-join";
import { CONNECT_AFTER_MS, clock } from "./queue-model";
import { rememberOpened, wasOpened } from "./queue-storage";
import type { useLeaveQueue } from "./use-queue";

/** One bar at the bottom of any page, above the tab bar on a phone. */
export function BottomBar({
	actions,
	label,
	line,
	title,
}: {
	actions: ReactNode;
	/** What the bar is about, for a screen reader. */
	label: string;
	line: ReactNode;
	title: string;
}) {
	return (
		<section
			aria-label={label}
			className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-2xl bg-card p-4 shadow-xl md:bottom-6"
			data-notice-bar=""
		>
			<div className="min-w-0 flex-1 basis-52">
				<p className="truncate font-semibold leading-tight" role="status">
					{title}
				</p>
				<p className="mt-1 text-muted-foreground text-sm tabular-nums">
					{line}
				</p>
			</div>
			<div className="flex flex-1 gap-2 sm:flex-none">{actions}</div>
		</section>
	);
}

/** The request that gives a place back. */
type Leave = Pick<ReturnType<typeof useLeaveQueue>, "isPending" | "mutate">;

export function LeaveButton({
	children,
	leave,
}: {
	children: ReactNode;
	leave: Leave;
}) {
	return (
		<Button
			busy={leave.isPending}
			className="flex-1"
			onClick={() => leave.mutate()}
			variant="outline"
		>
			{children}
		</Button>
	);
}

/** A phone cannot start the game: there the player connects from their PC. */
const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

/** Under the server's name: what happens next. */
function matchedLine(
	match: ServerQueueMatch,
	/** titan.tf's time, whatever the clock of this PC says. */
	now: number,
	{
		inGame,
		left,
		opened,
		touch,
	}: { inGame: boolean; left: number; opened: boolean; touch: boolean }
): string {
	if (inGame) {
		return `${match.map} · close this page and type !party in chat to go there`;
	}
	if (!(opened || touch)) {
		return `${match.map} · connecting in ${Math.max(1, Math.ceil(left / 1000))} s`;
	}
	const kept = clock(new Date(match.reservedUntil).getTime() - now);
	return touch
		? `${match.map} · open Titan on your PC within ${kept}`
		: `${match.map} · your place is kept for ${kept}`;
}

/**
 * The place is kept: the site connects by itself after a few seconds, once
 * per match, unless the player says "Not now". A browser may ask first
 * whether the page may open Steam; the button works without that. For the
 * server queue (#510) and "Challenge now" (#1894). The game's own browser
 * cannot open the link: there the plugin's menu has the key to go (#2202).
 */
export function ConnectBar({
	label,
	leave,
	match,
}: {
	label: string;
	leave: Leave;
	match: ServerQueueMatch;
}) {
	const inGame = useInGame();
	const now = useNow();
	const serverNow = useServerNow();
	const [since] = useState(() => Date.now());
	const [touch] = useState(isTouch);
	const [opened, setOpened] = useState(() => wasOpened(match.id));
	const left = since + CONNECT_AFTER_MS - now;
	const connect = () => {
		if (announceJoin()) {
			rememberOpened(match.id);
			setOpened(true);
			platform().joinServer(match.connectUrl);
		}
	};
	const latest = useRef(connect);
	useEffect(() => {
		latest.current = connect;
	});
	const due = !(inGame || opened || touch) && left <= 0;
	useEffect(() => {
		if (!due) {
			return;
		}
		// Another tab may have opened the game in the meantime.
		if (wasOpened(match.id)) {
			setOpened(true);
		} else {
			latest.current();
		}
	}, [due, match.id]);
	return (
		<BottomBar
			actions={
				<>
					<LeaveButton leave={leave}>Not now</LeaveButton>
					{inGame ? null : (
						<Button className="flex-1" onClick={connect}>
							{opened ? "Connect again" : "Connect now"}
						</Button>
					)}
				</>
			}
			label={label}
			line={matchedLine(match, serverNow, { inGame, left, opened, touch })}
			title={`${match.server} is ready`}
		/>
	);
}
