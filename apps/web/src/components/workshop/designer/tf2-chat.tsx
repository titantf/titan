/**
 * The shared TF2 chat renderer: one place that draws a chat line the way
 * the Titan plugins print it (`titan-chat/say.sp`, `format.sp`): the dead
 * and team prefixes, the name tag before or after the name, the name in
 * its team or dye colour, " : " and the message in the chat dye colour.
 * Used by every preview of the Item Designer and by the submission page.
 * No hooks: it renders on the server too.
 */
import { starTag } from "@hype/contracts/item-effects";
import type { TagSegment } from "@hype/contracts/workshop-tags";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { HeartText } from "@/components/social/heart-text";
import {
	type ChatTeam,
	cssHex,
	TF2_DEFAULT,
	TF2_WHITE,
	teamColor,
} from "./chat-colors";

/** A chat line keeps the spaces of its text. */
const LINE = "whitespace-pre-wrap break-words";

/** A piece of a line in one colour. */
export function Ink({
	color,
	children,
}: {
	color: string;
	children: ReactNode;
}) {
	return (
		<span style={{ color: cssHex(color, TF2_DEFAULT) }}>
			{typeof children === "string" ? (
				<HeartText>{children}</HeartText>
			) : (
				children
			)}
		</span>
	);
}

/** What a player's items change about their chat lines. */
export interface ChatLook {
	/** *DEAD* Tag: shown instead of `*DEAD*`, between the same stars. */
	deadTag?: { color: string; text: string } | null;
	/** Prefix Divider: shown instead of ` : ` between the name and the message. */
	divider?: { color: string; text: string } | null;
	/** Chat Dye: the colour of the message. */
	messageColor?: string | null;
	/** Name Dye: the colour of the name on this line's team. */
	nameColor?: string | null;
	/** Spectator Tag: shown instead of `*SPEC*`, between the same stars. */
	specTag?: { color: string; text: string } | null;
	/** Name Tag: coloured runs, and whether it goes after the name. */
	tag?: { afterName: boolean; segments: readonly TagSegment[] } | null;
}

/** Runs of text, each in its own colour (a name tag, a filled-in template). */
export function Runs({ segments }: { segments: readonly TagSegment[] }) {
	return (
		<>
			{segments.map((segment, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: positional runs of one string
				<Ink color={segment.color} key={i}>
					{segment.text}
				</Ink>
			))}
		</>
	);
}

/**
 * The state in front of a line (`Titan_ChatState`): `*DEAD*` while dead,
 * `*SPEC*` while spectating, or the equipped tag between the same stars, and
 * `(TEAM)` right after it in team chat.
 */
function StatePrefix({
	dead,
	look,
	spectating,
	teamOnly,
}: {
	dead: boolean;
	look: ChatLook;
	spectating: boolean;
	teamOnly: boolean;
}) {
	const own = spectating ? look.specTag : look.deadTag;
	const state =
		dead || spectating ? (
			<Ink color={own?.text ? own.color : TF2_DEFAULT}>
				{starTag(own?.text, spectating ? "*SPEC*" : "*DEAD*")}
			</Ink>
		) : null;
	return state || teamOnly ? (
		<>
			{state}
			<Ink color={TF2_DEFAULT}>{teamOnly ? "(TEAM) " : " "}</Ink>
		</>
	) : null;
}

/**
 * One chat line: `*DEAD*(TEAM) Tag Name : message`, in the order and
 * spacing the plugin builds it (`titan-chat/say.sp`); a Prefix Divider takes
 * the place of the ` : `.
 */
export function Tf2ChatLine({
	dead = false,
	look = {},
	message,
	name,
	team,
	teamOnly = false,
}: {
	dead?: boolean;
	look?: ChatLook;
	message: string;
	name: string;
	team: ChatTeam;
	teamOnly?: boolean;
}) {
	const tag = look.tag?.segments.some((s) => s.text) ? look.tag : null;
	const tagRuns = tag ? <Runs segments={tag.segments} /> : null;
	const spectating = team === "spec";
	return (
		<p className={LINE}>
			<StatePrefix
				dead={dead}
				look={look}
				spectating={spectating}
				teamOnly={teamOnly}
			/>
			{tagRuns && !tag?.afterName ? <>{tagRuns} </> : null}
			<Ink color={look.nameColor ?? teamColor(team)}>{name}</Ink>
			{tagRuns && tag?.afterName ? <> {tagRuns}</> : null}
			{look.divider?.text ? (
				<Ink color={look.divider.color}>{` ${look.divider.text} `}</Ink>
			) : (
				<Ink color={TF2_WHITE}> : </Ink>
			)}
			<Ink color={look.messageColor ?? TF2_WHITE}>{message}</Ink>
		</p>
	);
}

/** A line the server prints (join, leave, team change): free runs of colour. */
export function Tf2ServerLine({ children }: { children: ReactNode }) {
	return (
		<p className={LINE} style={{ color: cssHex(TF2_DEFAULT, TF2_DEFAULT) }}>
			{children}
		</p>
	);
}

/** Text as TF2 draws it over the game: heavy, with a hard drop shadow. */
export const GAME_TEXT =
	"font-sans font-semibold text-[15px] leading-6 [text-shadow:1px_1px_0_rgb(0_0_0/0.9)]";

/** A map-coloured backdrop for anything that shows the game, and its caption. */
export const GAME_BACKDROP =
	"overflow-hidden rounded-xl bg-[linear-gradient(135deg,#5a4a36_0%,#3a3128_42%,#20262c_100%)] p-3 sm:p-4";
export const GAME_CAPTION =
	"mb-2 font-display font-extrabold text-[11px] text-white/70 uppercase tracking-wide";

/**
 * The dark, game-like strip the lines sit on: a map-coloured backdrop and
 * TF2's chat box on it. Always dark, in both site themes: it is a picture
 * of the game.
 */
export function Tf2ChatStrip({
	children,
	className,
	label = "In game chat",
}: {
	children: ReactNode;
	className?: string;
	label?: string;
}) {
	return (
		<figure className={cn(GAME_BACKDROP, className)}>
			<figcaption className={GAME_CAPTION}>{label}</figcaption>
			{/* TF2's chat box: see-through black over the map. */}
			<div
				className={cn(
					"space-y-0.5 rounded-lg bg-black/55 px-3 py-2 text-[#fbeccb]",
					GAME_TEXT
				)}
			>
				{children}
			</div>
		</figure>
	);
}

/** A small caption between groups of lines in a strip ("Now", "Without it"). */
export function StripNote({ children }: { children: ReactNode }) {
	return (
		<p className="pt-1.5 font-normal text-[11px] text-white/60 leading-4 [text-shadow:none] first:pt-0">
			{children}
		</p>
	);
}
