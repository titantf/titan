// What the form of an open ban appeal holds, and what a save of it sends (#1629).
import type { BanAppealUpdateInput } from "@hype/contracts/admin-ban-appeals";
import type { OPEN_BAN_APPEAL_STATUSES } from "@hype/contracts/ban-appeal";

import { changedFields } from "@/lib/changed-fields";

export interface AppealEdit {
	message: string;
	status: (typeof OPEN_BAN_APPEAL_STATUSES)[number];
}

/**
 * Only what was changed since the form opened. An unchanged status must not go
 * along: staff may have decided the appeal meanwhile, and a status sent for a
 * decided appeal opens it again (#6196). `byStaff`: staff added the appeal,
 * so its text can change too.
 */
export function editsOf(
	start: AppealEdit,
	draft: AppealEdit,
	byStaff: boolean
): BanAppealUpdateInput {
	const { message, ...edits } = changedFields(
		{ ...draft, message: draft.message.trim() },
		start
	);
	return byStaff && message !== undefined ? { ...edits, message } : edits;
}
