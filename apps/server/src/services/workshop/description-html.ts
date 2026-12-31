// The description of a vote or a submission as HTML.

import { isLegacyDoc } from "@hype/db/lib/legacy-content";
import { renderContentMarkdown } from "../core/format";
import {
	linkLegacyMentions,
	resolveLegacyMentions,
} from "../core/legacy-mentions";

const profileHref = (steamId: string) => `/u/${steamId}`;

/**
 * `text` as HTML. In one from the old site a player can be a number
 * ("@4821") or a name with spaces: those link to the player, as in old forum
 * posts. A mention nobody matches stays text.
 */
export async function descriptionHtml(
	doc: { legacyId?: unknown },
	text: string
): Promise<string> {
	if (!(isLegacyDoc(doc) && text.includes("@"))) {
		return renderContentMarkdown(text);
	}
	const mentions = await resolveLegacyMentions([text]);
	return renderContentMarkdown(linkLegacyMentions(text, mentions, profileHref));
}
