// THE one wrapper around the workshop's chat previews.
//
// The Item Editor shows the in-game chat line of a name tag, a name dye and
// a chat dye with the workshop's shared TF2 chat renderer
// (components/workshop/designer/tf2-chat.tsx), the one the Item Designer and
// the submission page use. Nothing else in the editor imports from
// components/workshop.
import type { ItemKindId } from "@hype/contracts/staff-item-kinds";
import { parseItemFunction } from "@hype/contracts/staff-item-kinds";
import { decodeTagText, parseTagItemName } from "@hype/contracts/workshop-tags";

import {
	Tf2ChatLine,
	Tf2ChatStrip,
} from "@/components/workshop/designer/tf2-chat";

const TAG_PREFIX = /^(?:Limited |Signature )?Name Tag:\s*/iu;
const PLAYER = "Player";

/** Kinds that change how a chat line looks. */
export const hasChatPreview = (kind: ItemKindId): boolean =>
	kind === "nameTag" || kind === "nameDye" || kind === "chatDye";

/**
 * The chat line a player with this item would write. `name`: the stored
 * item name (a name tag's text is what follows "Name Tag: ", colour codes
 * included). `fn`: the function string. Null for kinds without a chat look
 * or while the colours are not set.
 */
export function ItemChatPreview({
	kind,
	name,
	fn,
}: {
	kind: ItemKindId;
	name: string;
	fn: string;
}) {
	const parts = parseItemFunction(kind, fn);
	if (kind === "nameTag" && parts.color) {
		const tag = parseTagItemName(name.replace(TAG_PREFIX, ""));
		const segments = decodeTagText(tag.text || "Tag", parts.color);
		return (
			<Tf2ChatStrip>
				<Tf2ChatLine
					look={{ tag: { afterName: tag.afterName, segments } }}
					message="hello!"
					name={PLAYER}
					team="blu"
				/>
			</Tf2ChatStrip>
		);
	}
	if (kind === "nameDye" && parts.red && parts.blu) {
		return (
			<Tf2ChatStrip>
				<Tf2ChatLine
					look={{ nameColor: parts.red }}
					message="on RED"
					name={PLAYER}
					team="red"
				/>
				<Tf2ChatLine
					look={{ nameColor: parts.blu }}
					message="on BLU"
					name={PLAYER}
					team="blu"
				/>
			</Tf2ChatStrip>
		);
	}
	if (kind === "chatDye" && parts.color) {
		return (
			<Tf2ChatStrip>
				<Tf2ChatLine
					look={{ messageColor: parts.color }}
					message="this is my chat colour"
					name={PLAYER}
					team="blu"
				/>
			</Tf2ChatStrip>
		);
	}
	return null;
}
