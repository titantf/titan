import type { StaffBulkAddResult } from "@hype/contracts/staff-maps-commands";

import { countLabel } from "@/lib/format";

/**
 * The toast after a paste: "Added 3 maps. 2 skipped, already in the library."
 * Says so plainly when nothing was added.
 */
export function bulkAddMessage(
	{ inserted, skipped }: StaffBulkAddResult,
	noun: string,
	place: string
): string {
	const added =
		inserted > 0
			? `Added ${countLabel(inserted, noun)}.`
			: `No ${noun}s added.`;
	return skipped > 0
		? `${added} ${skipped} skipped, already in the ${place}.`
		: added;
}
