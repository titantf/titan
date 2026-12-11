// How a text item shows in game, under its picture in the shop and inventory
// dialogs: the chat line, HUD title, death card or Chat Bubble drawn on the
// game's dark panel in the game's colours (both site themes), with the one
// line of where it shows (ITEM_EFFECTS `where`). Display only: the server and
// the plugins decide what is really shown.
import { renderEffectTemplate } from "@hype/contracts/item-effect-functions";
import type { ReactNode } from "react";

import { BubbleArt } from "./bubble-art";
import type { EffectItem } from "./effect-art";
import { effectItemOf } from "./effect-art";

/** TF2 chat colours as the Titan plugins print them (titan-chat). */
const RED_NAME = "#b8383b";
const CHAT_TEXT = "#fbeccb";
const SAMPLE_MESSAGE = "gg";

function Line({ children }: { children: ReactNode }) {
	return (
		<p className="text-[13px] leading-snug font-semibold [text-shadow:1px_1px_0_rgb(0_0_0/0.6)]">
			{children}
		</p>
	);
}

const You = () => <span style={{ color: RED_NAME }}>You</span>;

/** The in-game look of a text item, or null for any other item. */
export function EffectPreview({ item }: { item: EffectItem }) {
	const effect = effectItemOf(item);
	if (!effect) {
		return null;
	}
	const { color, spec } = effect;
	const text = effect.text || "Your text";
	const shown = <span style={{ color }}>{text}</span>;
	let scene: ReactNode;
	switch (spec.type) {
		case "Prefix Divider":
			scene = (
				<Line>
					<You /> {shown}{" "}
					<span style={{ color: CHAT_TEXT }}>{SAMPLE_MESSAGE}</span>
				</Line>
			);
			break;
		case "Spectator Tag":
		case "Dead Tag":
			scene = (
				<Line>
					{shown} <You />
					<span style={{ color: CHAT_TEXT }}> : {SAMPLE_MESSAGE}</span>
				</Line>
			);
			break;
		case "Hud Title":
			scene = (
				<div className="text-center">
					<Line>
						<You />
					</Line>
					<p className="text-[12px] font-semibold" style={{ color }}>
						{text}
					</p>
				</div>
			);
			break;
		case "Death Card":
			scene = (
				<div className="mx-auto max-w-64 rounded-md bg-black/50 px-3 py-2 text-center">
					<p className="text-[11px]" style={{ color: CHAT_TEXT }}>
						You were killed by <span style={{ color: RED_NAME }}>Player</span>
					</p>
					<p className="mt-1 text-[13px] font-semibold" style={{ color }}>
						"{text}"
					</p>
				</div>
			);
			break;
		case "Chat Bubble":
			scene = (
				<div className="flex flex-col items-center gap-2">
					<div className="w-32">
						<BubbleArt phrase={text} />
					</div>
					<Line>
						<You />
						<span style={{ color: CHAT_TEXT }}> : {text}</span>
					</Line>
				</div>
			);
			break;
		default:
			// Join, Join Team and Leave Messages: one chat line to everyone.
			scene = (
				<Line>
					<span style={{ color }}>
						{renderEffectTemplate(text, { name: "You", team: "BLU" })}
					</span>
				</Line>
			);
	}
	return (
		<figure className="space-y-2 rounded-lg bg-[#2a241e] p-3 text-[#fbeccb]">
			<figcaption className="text-[11px] text-[#a59a86]">
				{spec.where}
			</figcaption>
			<div className="rounded-md bg-black/40 px-3 py-2">{scene}</div>
		</figure>
	);
}
