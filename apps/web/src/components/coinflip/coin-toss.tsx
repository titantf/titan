"use client";

import { useEffect, useRef, useState } from "react";

import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { playSfx } from "@/lib/sfx";

import { SIDE_LABEL } from "./lib";
import type { Side } from "./types";

/** Length of the toss (`coin-lift` and `coin-spin` in arcade.css). */
const TOSS_MS = 2000;
const EDGES = [-3, -1.5, 0, 1.5, 3];

/** No travel: reduced motion or the Quiet look. */
function stillPage() {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-quiet")
	);
}

/**
 * The coin of a coinflip, with a RED and a BLU face. While the lobby waits
 * (`side` null) it turns slowly. When the flip is settled in front of the
 * viewer (`live`) it is tossed and lands on the winning side after two
 * seconds; `onLanded` then runs once. A flip that was over before the page
 * opened shows the coin lying on its side, with no toss.
 *
 * The caption is a polite status region, so the result is read out when the
 * coin lands, and not only to the player whose join settled it. Reduced
 * motion and the Quiet look: no toss, the result at once.
 */
export function CoinToss({
	side,
	result,
	live,
	celebrate = false,
	onLanded,
}: {
	side: Side | null;
	result: string;
	live: boolean;
	/** Confetti as it lands (the viewer won). */
	celebrate?: boolean;
	onLanded?: () => void;
}) {
	const [landed, setLanded] = useState(false);
	const landedCallback = useRef(onLanded);
	landedCallback.current = onLanded;
	const tossing = side !== null && live && !landed;

	useEffect(() => {
		if (!tossing) {
			return;
		}
		const land = () => {
			setLanded(true);
			playSfx("coin");
			landedCallback.current?.();
		};
		const timer = window.setTimeout(land, stillPage() ? 0 : TOSS_MS);
		return () => window.clearTimeout(timer);
	}, [tossing]);

	let state = "idle";
	if (side !== null) {
		state = "still";
		if (live) {
			state = landed ? "landed" : "toss";
		}
	}
	const caption = tossing ? "Flipping…" : result;
	return (
		<div className="flex flex-col items-center gap-1">
			<div
				aria-hidden="true"
				className="coin-stage"
				data-side={side ?? undefined}
				data-state={state}
			>
				<span className="coin-shadow" />
				<span className="coin-ring" />
				<div className="coin-lift">
					<div className="coin">
						{EDGES.map((z) => (
							<span
								className="coin-edge"
								key={z}
								style={{ "--z": `${z}px` } as React.CSSProperties}
							/>
						))}
						<span className="coin-face" data-side="1">
							{SIDE_LABEL[1].toUpperCase()}
						</span>
						<span className="coin-face" data-side="2">
							{SIDE_LABEL[2].toUpperCase()}
						</span>
					</div>
				</div>
				{celebrate && state === "landed" ? (
					<ConfettiBurst className="top-[55%]" count={28} spread={130} />
				) : null}
			</div>
			{side === null ? null : (
				<p
					aria-atomic="true"
					className="max-w-56 text-center text-sm font-medium"
					role="status"
				>
					{caption}
				</p>
			)}
		</div>
	);
}
