"use client";

import { useUnsavedGuard } from "@/components/admin/items/use-unsaved-guard";
import { ConfirmDialog } from "@/components/core/confirm-button";

/** Asks before a link (another tab too) or Back drops what is not saved on a page. */
export function LeaveGuard({
	description,
	dirty,
}: {
	/** What is lost, in words. */
	description: string;
	/** Something is not saved yet. */
	dirty: boolean;
}) {
	const guard = useUnsavedGuard(dirty);
	return (
		<ConfirmDialog
			confirmLabel="Leave without saving"
			description={description}
			destructive
			onConfirm={guard.leave}
			onOpenChange={(open) => (open ? undefined : guard.stay())}
			open={guard.pending !== null}
			title="Leave without saving?"
		/>
	);
}
