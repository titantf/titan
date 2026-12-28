import { PLUS_HEART } from "@hype/contracts/role-marks";
import type { ReactNode } from "react";

/** The look of the heart character: its own font (heart.css), never an emoji. */
export const HEART_FONT =
	"font-normal not-italic tracking-normal [font-family:Titan_Heart,sans-serif] [font-variant-emoji:text]";

/** The hearts of game text, with the signs that pick text or emoji. */
const HEARTS = /([\u2764\u2665][\uFE0E\uFE0F]?)/u;

/**
 * Text as the game writes it, each heart in it drawn as the Titan+ heart
 * (#4583): a phone turns a plain heart into an emoji, in its own colour. The
 * heart takes the colour of the text around it. Every preview of game text
 * goes through here. `as` is for text in an SVG.
 */
export function HeartText({
	as: Tag = "span",
	children,
}: {
	as?: "span" | "tspan";
	children: string;
}): ReactNode {
	if (!HEARTS.test(children)) {
		return children;
	}
	// The odd parts are the hearts.
	return children.split(HEARTS).map((part, index) =>
		index % 2 === 1 ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: parts of one text never reorder
			<Tag className={HEART_FONT} key={index}>
				{PLUS_HEART}
			</Tag>
		) : (
			part
		)
	);
}
