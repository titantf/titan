"use client";

// The text items that do not live in the chat box, each in its game spot on
// the viewer's own name: the Hud Title over the target HUD, the Death
// Card on the killer's screen and the Gravestone Message above its stone, as
// titan-hud draws them (item-cards.sp, gravestones.sp), and the Chat Bubble
// alone (it is never in chat). On the game's dark panel in both site themes. Chat items
// are chat-preview.tsx. Display only: the server and the plugins decide what is
// really shown.
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { HeartText } from "@/components/social/heart-text";
import { optionalPart } from "@/lib/optional-part";

import { BubbleArt } from "./bubble-art";
import { type EffectItem, effectItemOf } from "./effect-art";
import { GravestoneCallout } from "./gravestone-callout";
import { CHAT_WHITE } from "./preview/chat-lines";
import { useViewerName } from "./preview/viewer-name";

const UnusualBackdrop = dynamic(
	() =>
		optionalPart(
			import("./preview/unusual-backdrop").then((m) => m.UnusualBackdrop)
		),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

/** Text in the middle of the screen, in the game's HUD letters. */
function Hud({ children }: { children: ReactNode }) {
	return (
		<div className="grid justify-items-center gap-0.5 py-3 text-center text-[15px] leading-tight [overflow-wrap:anywhere] [text-shadow:1px_1px_0_rgb(0_0_0/0.85)]">
			{children}
		</div>
	);
}

/**
 * The in-game look of a text item, or null for any other item. `unusual` is
 * the copy's effect, which a gravestone has at the stone and its message.
 */
export function EffectPreview({
	item,
	unusual,
}: {
	item: EffectItem;
	unusual?: number | null;
}) {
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
					<p style={{ color }}>
						<HeartText>{text}</HeartText>
					</p>
					<p style={{ color: CHAT_WHITE }}>{name}</p>
				</Hud>
			);
			break;
		case "Death Card":
			// The killer reads the owner's name, then the quote, in one colour.
			scene = (
				<Hud>
					<p style={{ color }}>{name}</p>
					<p style={{ color }}>
						"<HeartText>{text}</HeartText>"
					</p>
				</Hud>
			);
			break;
		case "Gravestone Message":
			scene = (
				<GravestoneCallout
					effect={unusual ? <UnusualBackdrop effectId={unusual} /> : null}
					name={name}
					text={<HeartText>{text}</HeartText>}
				/>
			);
			break;
		default:
			// Chat Bubble: over the head, nowhere else.
			scene = (
				<div className="mx-auto w-32">
					<BubbleArt phrase={text} />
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
