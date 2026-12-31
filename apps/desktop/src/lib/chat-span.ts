// Reads the loaded part of a channel again, for what changed in it while live
// updates were away: lines that were deleted (#6209) or can be shown now.
import type { MessagesResponse } from "@hype/contracts/chat";
import { goneLines, idBefore } from "@hype/site/components/chat/loaded-lines";

import { laterId } from "./chat";
import { readGap } from "./chat-stream";

type Page = MessagesResponse & { gone: ReadonlySet<string> };

/** Reads from the line `oldest` up to the newest one shown, page by page. */
export function readSpan({
	apply,
	oldest,
	read,
	shown,
	stopped,
}: {
	apply: (page: Page) => void;
	oldest: string;
	read: (after: string) => Promise<MessagesResponse>;
	/** The ids on screen now. */
	shown: () => readonly string[];
	stopped: () => boolean;
}): Promise<void> {
	const newest = shown().reduce<string | null>(laterId, null) ?? oldest;
	return readGap<Page>({
		after: idBefore(oldest),
		apply,
		read: async (from) => {
			const after = from ?? oldest;
			const before = shown();
			const data = await read(after);
			const end = data.cursor.after;
			return {
				...data,
				gone: goneLines(before, after, data),
				// What comes after the newest line is read elsewhere.
				hasMore: data.hasMore && end !== null && end < newest,
			};
		},
		stopped,
	});
}
