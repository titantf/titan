/**
 * A Chat Bubble as the game draws it: TF2's own callout above the player's
 * head (always red with a cream edge and a dark pointer, whatever the team),
 * the phrase in white, exactly as written. Two pieces:
 * - `ChatBubbleMark`: the bubble alone. It is also the PICTURE of a Chat
 *   Bubble item on cards, in the shop and in the loadout, so a phrase needs no
 *   uploaded image. It scales with the font size of where it is put.
 * - `ChatBubbleScene`: the bubble over a player, and the same phrase in chat.
 * Always in the game's colours, in both site themes: it is a picture of the
 * game. No hooks: it renders on the server too.
 */
import { cn } from "@hype/ui/lib/utils";
import type { ChatTeam } from "./chat-colors";
import { teamColor } from "./chat-colors";
import {
	GAME_BACKDROP,
	GAME_CAPTION,
	Tf2ChatLine,
	Tf2ChatStrip,
} from "./tf2-chat";

/** The callout's fill, its edge and its pointer, read off the game. */
const BUBBLE_FILL = "#a63537";
const BUBBLE_EDGE = "#eadfc3";
const BUBBLE_POINTER = "#2e2b32";

/** Shown while a phrase is still empty (the staff editor, before typing). */
const EMPTY_PHRASE = "Your phrase";

export function ChatBubbleMark({
	className,
	phrase,
}: {
	className?: string;
	phrase: string;
}) {
	const text = phrase.trim();
	return (
		<span
			className={cn(
				"inline-flex max-w-full flex-col items-center font-sans leading-tight font-semibold",
				className
			)}
		>
			<span
				className="max-w-full rounded-[0.55em] px-[0.95em] py-[0.5em] text-center [overflow-wrap:anywhere] text-white [text-shadow:0.06em_0.06em_0_rgb(0_0_0/0.35)]"
				style={{
					backgroundColor: BUBBLE_FILL,
					// The callout's own edge, part of the picture of the game.
					boxShadow: `inset 0 0 0 0.13em ${BUBBLE_EDGE}`,
				}}
			>
				{text || <span className="text-white/55">{EMPTY_PHRASE}</span>}
			</span>
			<svg
				aria-hidden="true"
				className="mt-[0.2em] h-[0.75em] w-[1.7em]"
				viewBox="0 0 34 15"
			>
				<path
					d="M2.5 1.5h29L17 13.5z"
					fill={BUBBLE_POINTER}
					stroke={BUBBLE_EDGE}
					strokeLinejoin="round"
					strokeWidth={2}
				/>
			</svg>
		</span>
	);
}

/** Head and shoulders of a player in the team's colour: a stand-in, not a class. */
function Bust({ team }: { team: ChatTeam }) {
	const color = `#${teamColor(team)}`;
	return (
		<svg
			aria-hidden="true"
			className="-mb-3 h-24 w-40 sm:-mb-4"
			viewBox="0 0 160 96"
		>
			<circle cx="80" cy="30" fill={color} r="22" />
			<path
				d="M22 96c0-26 22-40 58-40s58 14 58 40z"
				fill={color}
				opacity="0.86"
			/>
			{/* A soft shade under the chin, so head and shoulders read apart. */}
			<ellipse cx="80" cy="57" fill="#000" opacity="0.22" rx="24" ry="6" />
		</svg>
	);
}

/**
 * Everything players see when a Chat Bubble is used: the callout above the
 * head (players near you, for a few seconds) and the phrase in chat.
 */
export function ChatBubbleScene({
	name,
	phrase,
	team = "red",
}: {
	name: string;
	phrase: string;
	team?: ChatTeam;
}) {
	const text = phrase.trim();
	return (
		<>
			<figure className={GAME_BACKDROP}>
				<figcaption className={GAME_CAPTION}>
					Above your head, for players near you
				</figcaption>
				<div className="flex flex-col items-center gap-1.5">
					<ChatBubbleMark className="text-[17px]" phrase={text} />
					<Bust team={team} />
				</div>
			</figure>
			<Tf2ChatStrip label="In chat, at the same moment">
				<Tf2ChatLine message={text || EMPTY_PHRASE} name={name} team={team} />
			</Tf2ChatStrip>
		</>
	);
}
