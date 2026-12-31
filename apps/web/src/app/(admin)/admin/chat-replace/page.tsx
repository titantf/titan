import type { Metadata } from "next";

import { ChatReplaceManager } from "@/components/admin/chat-replace/manager";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminAccess } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Chat replacements" };

/**
 * The words others read differently in chat (titantf/titan#177): staff add,
 * change, switch off and remove the rules. The API is
 * apps/server/src/routes/admin/chat-replace.ts.
 */
export default async function AdminChatReplacePage() {
	await requireAdminAccess("chatReplace", "/admin/chat-replace");
	return (
		<StaffPage
			description="Swap words in chat, in game and on the website. The logs keep what the player typed."
			title="Chat replacements"
		>
			<ChatReplaceManager />
		</StaffPage>
	);
}
