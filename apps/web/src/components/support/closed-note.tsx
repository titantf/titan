import { LockIcon } from "lucide-react";

/**
 * Over a closed ticket or report: what a reply does. The player reads how to
 * reopen their own case, staff read what their reply does to it.
 */
export function ClosedNote({ staff = false }: { staff?: boolean }) {
	return (
		<div className="flex items-start gap-2 rounded-lg bg-tint p-3 text-muted-foreground text-sm">
			<LockIcon className="mt-0.5 size-4 shrink-0" />
			<p>
				<strong className="text-foreground">This case is closed.</strong>{" "}
				{staff
					? "A reply reopens it and tells the player. Post & close sends the reply and keeps it closed."
					: "If your issue has not been resolved, you can reopen it by adding a reply."}
			</p>
		</div>
	);
}
