// The picture of a text item (@hype/contracts/item-effects): titles, tags,
// messages, death cards and dividers show their own text in their own colour
// on the dark game panel, and a Chat Bubble shows its phrase in TF2's callout
// (bubble-art.tsx). No uploaded image per item, so a new text item needs no
// art. A blank item (its owner writes the text) says so.
import { parseEffectFunction } from "@hype/contracts/item-effect-functions";
import type { ItemEffectSpec } from "@hype/contracts/item-effects";
import { itemEffectOf } from "@hype/contracts/item-effects";

import { BubbleArt, bubbleLines } from "./bubble-art";

/** The game's dark HUD panel and the muted caption on it. */
const PANEL = "#1a1612";
const CAPTION = "#a59a86";
const BLANK = "#8c8273";

export interface EffectItem {
	/** Item function (`#RRGGBB|text`); the shop and market send it as `effect`. */
	fn: string | null | undefined;
	type: string | null | undefined;
}

export interface ParsedEffectItem {
	color: string;
	spec: ItemEffectSpec;
	/** "" for a blank item. */
	text: string;
}

/** The type and checked text of a text item, or null for any other item. */
export function effectItemOf(item: EffectItem): ParsedEffectItem | null {
	const spec = itemEffectOf(item.type);
	if (!spec) {
		return null;
	}
	const parsed = parseEffectFunction(spec, item.fn);
	if (!parsed.ok) {
		return null;
	}
	return { color: parsed.value.color, spec, text: parsed.value.text };
}

/** What a text shows on the card: templates read with the player as "You". */
function shownText(effect: ParsedEffectItem): string {
	return effect.text.replaceAll("{name}", "You").replaceAll("{team}", "BLU");
}

/** A text item's own picture in a 128 unit frame, or null for other items. */
export function EffectItemArt({ item }: { item: EffectItem }) {
	const effect = effectItemOf(item);
	if (!effect) {
		return null;
	}
	if (effect.spec.kind === "phrase") {
		return <BubbleArt phrase={effect.text} />;
	}
	const blank = effect.text === "";
	const lines = blank ? ["Your text"] : bubbleLines(shownText(effect));
	const longest = Math.max(...lines.map((line) => line.length), 1);
	const size =
		effect.spec.kind === "divider"
			? 40
			: Math.max(9, Math.min(17, 100 / (longest * 0.56)));
	const height = lines.length * size * 1.15;
	const top = 70 - height / 2;
	return (
		<svg
			aria-label={blank ? `${effect.spec.label}, your own text` : effect.text}
			className="size-full"
			role="img"
			viewBox="0 0 128 128"
			xmlns="http://www.w3.org/2000/svg"
		>
			<rect fill={PANEL} height="104" rx="12" width="116" x="6" y="12" />
			<text
				fill={CAPTION}
				fontFamily="var(--font-mona-sans), ui-sans-serif, system-ui"
				fontSize="9"
				fontWeight="600"
				letterSpacing="0.6"
				textAnchor="middle"
				x="64"
				y="30"
			>
				{effect.spec.label.toUpperCase()}
			</text>
			<text
				fill={blank ? BLANK : effect.color}
				fontFamily="var(--font-mona-sans), ui-sans-serif, system-ui"
				fontSize={size}
				fontStyle={blank ? "italic" : undefined}
				fontWeight="700"
				textAnchor="middle"
				x="64"
				y={top + size * 0.9}
			>
				{lines.map((line, index) => (
					<tspan
						dy={index === 0 ? 0 : size * 1.15}
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed lines of one phrase, never reordered
						key={`${index}-${line}`}
						x="64"
					>
						{line}
					</tspan>
				))}
			</text>
		</svg>
	);
}
