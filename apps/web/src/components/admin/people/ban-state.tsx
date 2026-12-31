// The state of a ban in words, for the ban history of a player and the bans
// given from a report.
import type { BanHistoryRow } from "@hype/contracts/admin";
import type { ReactNode } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";
import type { Tone } from "@/components/admin/kit/status-pill";

/** How one ban stands now: lifted, for good, until a day, or over. */
export function banState(
	b: Pick<BanHistoryRow, "expiresAt" | "permanent" | "revokedAt">
): { label: ReactNode; tone: Tone } {
	if (b.revokedAt) {
		return {
			label: (
				<span>
					Lifted <StaffTime date={b.revokedAt} dateOnly line relative={false} />
				</span>
			),
			tone: "neutral",
		};
	}
	if (b.permanent) {
		return { label: "For good", tone: "bad" };
	}
	return b.expiresAt && new Date(b.expiresAt).getTime() > Date.now()
		? {
				label: (
					<span>
						Until{" "}
						<StaffTime date={b.expiresAt} dateOnly line relative={false} />
					</span>
				),
				tone: "bad",
			}
		: { label: "Expired", tone: "neutral" };
}
