// Chat text in the message boxes stays when the window goes to the tray
// (lib/page-memory.ts). Loaded with the Chat page, not at the start.
import {
	allDrafts,
	type ChatDraft,
	putDrafts,
	watchDrafts,
} from "@hype/site/components/chat/chat-drafts";

import { keepInMemory, memoryChanged } from "./page-memory";

keepInMemory<[string, ChatDraft][]>(
	"chat-drafts",
	() => {
		const drafts = allDrafts();
		return drafts.length > 0 ? drafts : null;
	},
	putDrafts
);
// A message that could not be sent comes back into its box.
watchDrafts(memoryChanged);
