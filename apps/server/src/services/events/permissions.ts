// What a viewer may do on the page of an event.
import type { EventDetail } from "@hype/contracts/events";
import { asShown } from "../../lib/staff-buttons";
import { type Actor, canEdit, type EventLean, isHost, isStaff } from "./access";
import type { GuildEventAccess } from "./guild-viewer";

/** The buttons on the page of an event; its guild runs a guild-only one. */
export function permissionsOf(
	event: EventLean,
	viewer: Actor | null,
	access: GuildEventAccess | null
): EventDetail["permissions"] {
	const shown = asShown(viewer);
	return access
		? {
				canEdit: access.manages && !event.deleted,
				canModerate: isStaff(shown) && !event.deleted,
				isHost: access.manages,
			}
		: {
				canEdit: canEdit(shown, event),
				canModerate: isStaff(shown),
				isHost: isHost(viewer, event),
			};
}
