"use client";

import { type RefObject, useEffect, useState } from "react";
import { prettyMap } from "@/components/servers/rotation-model";
import { prefersReducedMotion } from "@/lib/a11y";
import type { Row } from "../browser-model";
import { PlayButton } from "../lobby/play-panel";
import { Art } from "./playlist-art";
import type { Playlist } from "./playlist-model";
import "@/servers-list.css";

/** Whether the page is scrolled past the element: it is above the window. */
function usePassed(ref: RefObject<HTMLElement | null>): boolean {
	const [passed, setPassed] = useState(false);
	useEffect(() => {
		const node = ref.current;
		if (!node || typeof IntersectionObserver === "undefined") {
			return;
		}
		const observer = new IntersectionObserver((entries) => {
			const last = entries.at(-1);
			if (last) {
				setPassed(!last.isIntersecting && last.boundingClientRect.top < 0);
			}
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, [ref]);
	return passed;
}

/**
 * PLAY while the page is scrolled down to the server list and below (#994):
 * the picked playlist, its map and seats, and the same PLAY, in one slim bar
 * at the top of the window. It takes no room on the page and shows only once
 * the stage's own PLAY is out of sight. A press on the playlist goes back up
 * to the stage, to pick another.
 */
export function PlayBar({
	playlist,
	playingHere,
	spot,
	stage,
	target,
}: {
	playlist: Playlist;
	/** The player is in game on `target` now. */
	playingHere: boolean;
	/** Around the stage's PLAY. */
	spot: RefObject<HTMLDivElement | null>;
	stage: RefObject<HTMLElement | null>;
	/** What PLAY joins, as on the stage. */
	target: Row;
}) {
	const passed = usePassed(spot);
	const s = target.server.state;
	const toStage = () => {
		stage.current?.scrollIntoView({
			behavior: prefersReducedMotion() ? "auto" : "smooth",
			block: "start",
		});
		// This bar goes away on the way up: the focus waits on the stage's PLAY.
		const play = spot.current?.querySelector("a") ?? spot.current;
		play?.focus({ preventScroll: true });
	};
	return (
		<div className="play-bar-place mb-0">
			{passed ? (
				<section
					aria-label={`${playlist.name}, picked`}
					className="play-bar dark"
					data-mode={playlist.mode.key}
				>
					<button
						aria-label={`${playlist.name}, picked. Back to the playlists`}
						className="play-bar-what"
						onClick={toStage}
						type="button"
					>
						<span aria-hidden="true" className="play-bar-art">
							<Art src={playlist.cover} />
						</span>
						<span className="min-w-0 flex-1">
							<span className="play-bar-name">{playlist.name}</span>
							<span className="play-bar-line">
								<span className="min-w-0 truncate">
									{s ? s.mapName || prettyMap(s.map) : "Map unknown"}
								</span>
								<span className="shrink-0 tabular-nums">
									{target.humans} of {target.slots}
								</span>
							</span>
						</span>
					</button>
					<PlayButton
						className="w-auto shrink-0 [&_svg]:size-5"
						playingHere={playingHere}
						row={target}
					/>
				</section>
			) : null}
		</div>
	);
}
