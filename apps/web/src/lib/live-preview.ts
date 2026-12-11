/**
 * Whether a draft has anything the rich editor cannot draw itself. Bold,
 * lists, links and pictures already look right while typing; the forum's
 * tags, embeds and emotes stay text in the editor, so the composers show a
 * small preview under it only then.
 */
const TOKENS: readonly RegExp[] = [
	// The forum's tags.
	/\[\/?(?:color|center|video|spoiler)\b/iu,
	// Thread and item embeds.
	/!(?:thread|item) \S/iu,
	// Emotes (:name:).
	/:[A-Za-z0-9_]+:/u,
];

export function wantsPreview(text: string): boolean {
	return TOKENS.some((pattern) => pattern.test(text));
}
