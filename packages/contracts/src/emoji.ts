/**
 * Standard emoji as reactions, next to the site's own emotes (#6344, #6345).
 * No zod here, so every client can read it. A reaction is named by one text:
 * the id of a site emote, or the emoji itself.
 */

const EMOTE_ID = /^[a-f\d]{24}$/i;

/** The longest emoji (two people with skin tones) is well under this. */
export const REACTION_ID_MAX = 40;

/** Different reactions one post, comment, thread or reply can have. */
export const REACTION_KINDS_MAX = 20;

/** Different reactions one player can give to the same thing. */
export const REACTION_OWN_MAX = 5;

/** A reaction on a forum thread only: everywhere else the heart is the like. */
export const HEART_REACTION = "❤️";

/** One tap away in the tray, beside the heart. */
export const QUICK_REACTIONS = ["👍", "🔥", "😂", "😮", "👏"] as const;

/** Whether this reaction is a standard emoji, not one of the site's emotes. */
export const isEmojiReaction = (id: string): boolean => !EMOTE_ID.test(id);

/** The flag that knows emoji of several parts; newer than our build target. */
const SETS: string = "v";
let oneEmoji: RegExp | null = null;

/**
 * Whether `text` is exactly one real emoji, written in full. The rule comes
 * with the runtime; older browsers do not have it, so only the server asks.
 */
export function isOneEmoji(text: string): boolean {
	if (text.length > REACTION_ID_MAX) {
		return false;
	}
	// Made on the first question: at the top it would break older browsers.
	oneEmoji ??= new RegExp("^\\p{RGI_Emoji}$", SETS);
	return oneEmoji.test(text);
}
