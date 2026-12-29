/**
 * Small pictures of the game for the kinds that do not live in chat: the
 * target HUD a teammate sees with a Hud Title, the Death Card on the killer's
 * screen, a Title over the head, a Building Title over a sentry gun and a
 * Gravestone Message, as `titan-hud` draws them (`target.sp`,
 * `item-cards.sp`, `overhead.sp`, `building-titles.sp`, `gravestones.sp`).
 * Always dark, like the game. No hooks: they render on the server too.
 */
import {
	DEATH_RAGDOLL_LOOKS,
	isDeathRagdollLook,
} from "@hype/contracts/death-ragdolls";
import {
	parseTitleGradient,
	titleGradientStyle,
} from "@hype/contracts/title-gradient";
import { shownTitleSize, TITLE_SIZE_NORMAL } from "@hype/contracts/title-size";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

import { GravestoneCallout } from "@/components/items/gravestone-callout";
import { HeartText } from "@/components/social/heart-text";

import { Bust } from "./chat-bubble-scene";
import { RagdollPicture } from "./ragdoll-picture";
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

/** The words as the game writes them, or the stand-in while there are none. */
const Words = ({ empty, words }: { empty: string; words: string }) =>
	words ? <HeartText>{words}</HeartText> : <Empty>{empty}</Empty>;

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
				<Words empty="Your title" words={title} />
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
					<Words empty={'"Your quote"'} words={quote && `"${quote}"`} />
				</p>
			</div>
		</Scene>
	);
}

/** A title's words in its colour, or moving through its gradient. */
function TitleWords({
	color,
	gradient,
	words,
}: {
	/** CSS colour. */
	color: string;
	/** A gradient spec, "" for one colour. */
	gradient: string;
	words: string;
}) {
	const parsed = parseTitleGradient(gradient);
	if (!(parsed && words)) {
		return (
			<p className="max-w-full break-words" style={{ color }}>
				<Words empty="Your title" words={words} />
			</p>
		);
	}
	const look = titleGradientStyle(parsed);
	return (
		// The letters are cut out of the gradient, so TF2's text shadow would
		// lie on top of them.
		<p className="max-w-full break-words [text-shadow:none]">
			<span
				className={cn("flair-name--spectrum flair-anim", look.className)}
				style={look.style as CSSProperties}
			>
				<HeartText>{words}</HeartText>
			</span>
		</p>
	);
}

/** A title's words with its Unusual effect (UnusualBackdrop) around them. */
function WithEffect({
	children,
	effect,
}: {
	children: ReactNode;
	effect?: ReactNode;
}) {
	if (!effect) {
		return children;
	}
	return (
		<div className="relative isolate mt-8 max-w-full">
			<div className="pointer-events-none absolute -inset-x-10 -inset-y-8 -z-10">
				{effect}
			</div>
			{children}
		</div>
	);
}

/**
 * A Title over its owner's head. `size` is a resized title's percent of the
 * normal size (#1676); the title grows upwards from the same line, as in game.
 */
export function TitleOverHead({
	color,
	effect,
	figure,
	gradient,
	size = TITLE_SIZE_NORMAL,
	words,
}: {
	color: string;
	effect?: ReactNode;
	/** Who stands under it, a plain head and shoulders by default. */
	figure?: ReactNode;
	gradient: string;
	size?: number;
	words: string;
}) {
	return (
		<figure className={GAME_BACKDROP}>
			<figcaption className={GAME_CAPTION}>
				Above your head, for players near you
			</figcaption>
			<div
				className={cn(
					"flex flex-col items-center gap-2 pt-2 text-center",
					GAME_TEXT
				)}
			>
				<WithEffect effect={effect}>
					<div
						className="flex min-h-9 max-w-full flex-col justify-end"
						style={{
							fontSize: `${shownTitleSize(size) / 100}em`,
							lineHeight: 1.3,
						}}
					>
						<TitleWords color={color} gradient={gradient} words={words} />
					</div>
				</WithEffect>
				{figure ?? <Bust team="red" />}
			</div>
		</figure>
	);
}

/** A Building Title over a sentry gun. */
export function TitleOverBuilding({
	color,
	effect,
	words,
}: {
	color: string;
	effect?: ReactNode;
	words: string;
}) {
	return (
		<Scene caption="Above your sentry gun, dispenser and teleporters">
			<WithEffect effect={effect}>
				<TitleWords color={color} gradient="" words={words} />
			</WithEffect>
			<span
				aria-hidden
				className="mt-2 block size-24 bg-[url(/hud/tf2/sentry-3.webp)] bg-center bg-contain bg-no-repeat"
			/>
		</Scene>
	);
}

/** A dead body in a Death Ragdoll's look. */
export function DeathRagdoll({ look }: { look: string }) {
	if (!isDeathRagdollLook(look)) {
		return null;
	}
	return (
		<Scene caption="Your body when you die, or the players you kill">
			<RagdollPicture className="size-40 object-contain" look={look} />
			<p className="text-white">{DEATH_RAGDOLL_LOOKS[look]}</p>
			{look === "Random" ? (
				<p className="text-[13px] text-white/75">
					Every body gets another look
				</p>
			) : null}
		</Scene>
	);
}

/** A Gravestone Message above the stone. */
export function Gravestone({ name, text }: { name: string; text: string }) {
	return (
		<Scene caption="Where you died, for players near it">
			<GravestoneCallout
				name={name}
				text={<Words empty="Your message" words={text} />}
			/>
		</Scene>
	);
}
