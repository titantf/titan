// Card designer applications (#897): community artists draw the Series 7
// playing card deck (#351). "Card designer" is a position of the staff
// applications system (./staff-applications.ts, form in
// ./staff-application-questions.ts); this file holds what the form, the
// banner on the cards pages, the staff accept action and its brief share.
//
// Pure data and functions: web, native and the server import this file.
import { z } from "zod";

import { CARD_DESIGNER_POSITION } from "./card-designer-position";

/** Set it to false to close applications before the deadline. */
const CARD_DESIGNER_APPLICATIONS_OPEN: boolean = true;

// Without zod, for client bundles: ./card-designer-position.
export { CARD_DESIGNER_POSITION } from "./card-designer-position";

/** The form, as the banner and the /apply card link to it. */
export const CARD_DESIGNER_APPLY_HREF = `/apply/${CARD_DESIGNER_POSITION}`;

/** Title key (./title-keys.ts) of the title an accepted application gives. */
export const CARD_DESIGNER_TITLE_KEY = "card-designer";
/** The title as players read it. */
export const CARD_DESIGNER_TITLE_TEXT = "Card Designer";

/** Last day to send art (UTC), decided by Engineer 3 on #897. */
export const CARD_DESIGNER_DEADLINE = "2027-01-31";
export const CARD_DESIGNER_DEADLINE_LABEL = "31 January 2027";
const DEADLINE_END = Date.parse(CARD_DESIGNER_DEADLINE) + 86_400_000;

/**
 * While true, players can apply, and the trading cards and collection pages
 * and the in-game chat tips show the call for designers. After the last day to
 * send art the position, its banner, its card on /apply and its chat tip
 * (bootstrap section `applications`) go away together.
 */
export const cardDesignerApplicationsOpen = (now: Date): boolean =>
	CARD_DESIGNER_APPLICATIONS_OPEN && now.getTime() < DEADLINE_END;

/**
 * The brief an accepted designer gets (Designer 2's brief on #351): one
 * line per topic, in the order the reply lists them.
 */
export const CARD_DESIGNER_BRIEF: readonly (readonly [
	topic: string,
	text: string,
])[] = [
	[
		"Deck",
		"Series 7 is a playing card deck: 52 cards (Spades, Hearts, Diamonds and Clubs, each Ace to King) plus 2 Jokers.",
	],
	[
		"Card size",
		"The full face is 1188x1716 px (63x88 mm, poker ratio). Send a PNG or lossless WebP of at least 1188x1716, and keep everything that matters 60 px inside the edge.",
	],
	[
		"Frame",
		"Titan draws the frame, not you: the rounded card, the suit and rank in the corners and your credit on the bottom line, in the site's fonts. Send only the art.",
	],
	[
		"Rarity",
		"2 to 10 are Common, Jacks Uncommon, Queens Rare, Kings Epic, and the Aces and Jokers Legendary.",
	],
	[
		"Rules",
		"No AI-generated images and no traced or ripped art. TF2 fan art follows Valve's fan content terms. You keep the credit, and titan.tf may use the art.",
	],
	["Deadline", `Send your art by ${CARD_DESIGNER_DEADLINE_LABEL}.`],
	[
		"How to send it",
		"Reply on this ticket with a download link to the full-size file, and say which card it is (for example, Queen of Hearts).",
	],
];

/** The brief as the staff reply on the accepted application's ticket. */
export function cardDesignerBriefMarkdown(name: string): string {
	const lines = CARD_DESIGNER_BRIEF.map(
		([topic, text]) => `- **${topic}**: ${text}`
	);
	const who = name.trim();
	const hello = who ? `Welcome aboard, ${who}!` : "Welcome aboard!";
	return [
		`${hello} Your card designer application is accepted, and the ${CARD_DESIGNER_TITLE_TEXT} title is in your inventory.`,
		"#### The brief",
		lines.join("\n"),
		"Your name goes on every card you draw, in the collection and on the card itself.",
	].join("\n\n");
}

const iso = z.string();

/** GET /api/support/admin/tickets/:number/card-designer (and the accept result). */
export const cardDesignerReviewSchema = z.object({
	acceptedAt: iso.nullable(),
	acceptedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
	/** The application's id. */
	id: z.string(),
	status: z.enum(["pending", "accepted"]),
});
export type CardDesignerReview = z.infer<typeof cardDesignerReviewSchema>;
