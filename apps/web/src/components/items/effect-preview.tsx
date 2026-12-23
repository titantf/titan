"use client";

// The text items that do not live in the chat box, each in its game spot on
// the viewer's own name: the Hud Title over the target HUD, the Death
// Card on the killer's screen and the Gravestone Message above its stone, as
// titan-hud draws them (item-cards.sp, gravestones.sp), and the Chat Bubble
// with its chat line. On the game's dark panel in both site themes. Chat items
// are chat-preview.tsx. Display only: the server and the plugins decide what is
// really shown.
import type { ReactNode } from "react";

import { BubbleArt, CALLOUT_EDGE, CALLOUT_RED } from "./bubble-art";
import { type EffectItem, effectItemOf } from "./effect-art";
import { CHAT_WHITE, TEAM_RED } from "./preview/chat-lines";
import { ChatLine } from "./preview/chat-preview";
import { useViewerName } from "./preview/viewer-name";

/** Text in the middle of the screen, in the game's HUD letters. */
function Hud({ children }: { children: ReactNode }) {
	return (
		<div className="grid justify-items-center gap-0.5 py-3 text-center text-[15px] leading-tight [overflow-wrap:anywhere] [text-shadow:1px_1px_0_rgb(0_0_0/0.85)]">
			{children}
		</div>
	);
}

/** The in-game look of a text item, or null for any other item. */
export function EffectPreview({ item }: { item: EffectItem }) {
	const name = useViewerName();
	const effect = effectItemOf(item);
	if (!effect) {
		return null;
	}
	const { color, spec } = effect;
	const text = effect.text || "Your text";
	let scene: ReactNode;
	switch (spec.type) {
		case "Hud Title":
			scene = (
				<Hud>
					<p style={{ color }}>{text}</p>
					<p style={{ color: CHAT_WHITE }}>{name}</p>
				</Hud>
			);
			break;
		case "Death Card":
			// The killer reads the owner's name, then the quote, in one colour.
			scene = (
				<Hud>
					<p style={{ color }}>{name}</p>
					<p style={{ color }}>"{text}"</p>
				</Hud>
			);
			break;
		case "Gravestone Message":
			// TF2's own callout above the stone: white on red, whatever the item's colour.
			scene = (
				<div className="grid justify-items-center gap-2 py-2">
					<div
						className="max-w-full rounded-lg border-2 px-3 py-2 text-center font-bold text-[15px] text-white leading-tight [overflow-wrap:anywhere]"
						style={{ background: CALLOUT_RED, borderColor: CALLOUT_EDGE }}
					>
						<p>{name}</p>
						<p>"{text}"</p>
					</div>
					<div className="h-16 w-14 rounded-t-[2rem] border-2 border-[#6f6a62] border-b-4 bg-[#4b4742]" />
				</div>
			);
			break;
		default:
			// Chat Bubble: over the head, and the same words in chat.
			scene = (
				<div className="grid justify-items-center gap-2">
					<div className="w-32">
						<BubbleArt phrase={text} />
					</div>
					<ChatLine
						runs={[
							{ color: TEAM_RED, text: name },
							{ color: CHAT_WHITE, text: ` : ${text}` },
						]}
					/>
				</div>
			);
	}
	return (
		<figure className="item-chat rounded-lg bg-[#2a241e] p-3">
			<div className="item-chat-box">{scene}</div>
			<figcaption className="item-chat-note">{spec.where}</figcaption>
		</figure>
	);
}
