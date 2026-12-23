// Which buttons a staff member sees while their session has not passed two-step
// sign-in (#484). Such a session acts as a player (`actingUser` in ./http.ts):
// the server refuses staff work and keeps hidden content hidden. The buttons
// stay, because pressing one is what opens the setup or the check, after which
// the same action runs.
//
// `shownRole` is for the flags of an answer (`canDelete`, `canModerate`) and
// for perks that come with a role. Never decide with it what somebody may do
// or read: that is `user.role`.
import { AsyncLocalStorage } from "node:async_hooks";

/** The role of the account behind a request that acts as a player. */
const realRole = new AsyncLocalStorage<string>();

/** Runs the rest of a request; `role` only while the staff door is closed. */
export const withShownRole = <T>(role: string | null, run: () => T): T =>
	role ? realRole.run(role, run) : run();

/** The viewer's own role, as their buttons show it. */
export const shownRole = (
	role: string | null | undefined
): string | null | undefined => realRole.getStore() ?? role;

/** The viewer with that role, for helpers that take a viewer. */
export const asShown = <T extends { role?: string | null }>(
	viewer: T | null
): T | null => (viewer ? { ...viewer, role: shownRole(viewer.role) } : null);
