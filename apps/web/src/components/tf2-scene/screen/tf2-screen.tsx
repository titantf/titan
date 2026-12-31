// Scene A: a TF2 screen with the Titan HUD and chat drawn where the game
// draws them, so a Titan+ preview reads like a screenshot. Sizes follow
// TF2's HUD grid, 480 units high and 853 wide at 16:9: the chat box
// (HudChat) at x 10, y 275, 320 by 120 in Verdana bold 12; SourceMod HUD
// text at its SetHudTextParams screen fraction, in Verdana 12. A narrow frame
// shows the left part of the screen (tf2-scene.css). The map is a 2Fort
// screenshot (public/hud/tf2/CREDITS.txt).
import type { Run } from "@hype/contracts/chat-prefix-look";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

import { HeartText } from "@/components/social/heart-text";

/** Coloured runs of one line. */
export function Runs({ runs }: { runs: readonly Run[] }) {
	return runs.map((run, index) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: runs never reorder
		<span key={index} style={{ color: run.color }}>
			<HeartText>{run.text}</HeartText>
		</span>
	));
}

/** HUD text: its lines and colour. */
export interface HudText {
	color: string;
	lines: readonly string[];
	/** SetHudTextParams alpha as 0–1 (text and shadow); opaque when left out. */
	opacity?: number;
}

/** The screen in HUD units at 16:9. */
const SCREEN_WIDTH = 853.33;
const SCREEN_HEIGHT = 480;
const units = (value: number) => `calc(${value.toFixed(2)} * var(--u))`;

/** SetHudTextParams x, y: a screen fraction. */
const hudPlace = (x: number, y: number): CSSProperties => ({
	left: units(x * SCREEN_WIDTH),
	top: units(y * SCREEN_HEIGHT),
});

function Hud({
	at,
	className,
	text,
}: {
	at?: [number, number];
	className?: string;
	text?: HudText;
}) {
	if (!text?.lines.length) {
		return null;
	}
	return (
		<p
			className={cn("tf2-screen-hud", className)}
			style={{
				...(at ? hudPlace(at[0], at[1]) : null),
				color: text.color,
				opacity: text.opacity,
			}}
		>
			<HeartText>{text.lines.join("\n")}</HeartText>
		</p>
	);
}

export interface Tf2ScreenProps {
	/** Chat lines, oldest first (the newest is at the bottom). */
	chat?: readonly (readonly Run[])[];
	children?: ReactNode;
	className?: string;
	/** What the picture shows, for screen readers. */
	label: string;
	/** titan-hud level.sp, top left (0.03, 0.03). */
	levelHud?: HudText;
	/**
	 * titan-hud target.sp, centred under the crosshair (-1, 0.57); in a narrow
	 * frame it stands on the chat box (tf2-scene.css).
	 */
	targetHud?: HudText;
}

export function Tf2Screen({
	chat = [],
	children,
	className,
	label,
	levelHud,
	targetHud,
}: Tf2ScreenProps) {
	return (
		<figure aria-label={label} className={cn("tf2-screen", className)}>
			<div className="tf2-screen-view">
				<Hud at={[0.03, 0.03]} text={levelHud} />
				<Hud className="tf2-screen-target" text={targetHud} />
				{chat.length > 0 ? (
					<div aria-label="Chat" className="tf2-screen-chat" role="log">
						{chat.map((runs, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: chat lines keep their order
							<p className="tf2-screen-chat-line" key={index}>
								<Runs runs={runs} />
							</p>
						))}
					</div>
				) : null}
				{children}
			</div>
		</figure>
	);
}
