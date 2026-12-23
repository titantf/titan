// Staff application progress on the player's own profile (#1480): who gets it
// and which position it counts towards. The numbers are the apply page's own
// checklist (/api/support/applications/:position/eligibility), which the
// server reads for the signed-in account only.
import { hasRole } from "@hype/auth/role-rank";
import type { StaffPosition } from "@hype/contracts/staff-applications";

/** The first staff role: any player can apply for it, admin needs it first. */
export const PROGRESS_POSITION: StaffPosition = "moderator";

/** True on the viewer's own profile, until they are staff. */
export function showsStaffProgress(
	viewer: { role?: string | null; steamId?: string | null } | null | undefined,
	steamId: string
): boolean {
	return Boolean(
		viewer?.steamId &&
			viewer.steamId === steamId &&
			!hasRole(viewer.role ?? "user", "mod")
	);
}
