"use client";

// How a chat item looks in TF2's chat box, on the viewer's own name: the
// dyes, name tags, the prefix divider, the *DEAD* and spectator tags and the
// join and leave messages. The lines and colours are chat-lines.ts.
import { cn } from "@hype/ui/lib/utils";

import { PaintedText } from "@/components/paint/paint-swatch";
import { HeartText } from "@/components/social/heart-text";

import { type ChatItem, type ChatRun, chatScene } from "./chat-lines";
import { useViewerName } from "./viewer-name";

function Run({ run }: { run: ChatRun }) {
	return run.gradient ? (
		// The gradient is clipped to the letters: a shadow would cover it.
		<PaintedText className="[text-shadow:none]" spec={run.gradient}>
			<HeartText>{run.text}</HeartText>
		</PaintedText>
	) : (
		<span style={{ color: run.color }}>
			<HeartText>{run.text}</HeartText>
		</span>
	);
}

/** One line of the game's chat. */
export function ChatLine({ runs }: { runs: readonly ChatRun[] }) {
	return (
		<p className="item-chat-line">
			{runs.map((run, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line never move
				<Run key={i} run={run} />
			))}
		</p>
	);
}

/** The chat box, or null when the item does not show in chat. */
export function ChatPreview({
	item,
	className,
}: {
	item: ChatItem;
	className?: string;
}) {
	const scene = chatScene(item, useViewerName());
	if (!scene) {
		return null;
	}
	return (
		<figure className={cn("item-chat", className)}>
			<div className="item-chat-box">
				{scene.lines.map((runs, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: the lines of one item never move
					<ChatLine key={i} runs={runs} />
				))}
			</div>
			<figcaption className="item-chat-note">{scene.note}</figcaption>
		</figure>
	);
}
