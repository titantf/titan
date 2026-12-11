// Retention periods (CEO decision, 7 Dec 2026) and their floor. Each period
// is a fixed named constant in whole days, rounded up so a calendar period is
// never shortened: 12 months is 366 days (a leap year), 6 months is 184 days
// (July to December), 2 years is 731 days. A run may only use a cutoff at
// least as old as its period (`retentionCutoff`): asking for a younger one
// throws instead of deleting newer data.

const DAY_MS = 86_400_000;

/** Chat messages (chat_messages): 12 months after they were sent. */
export const CHAT_MESSAGE_RETENTION_DAYS = 366;
/** Joins and leaves of game servers (server_connects, server_disconnects): 12 months. */
export const JOIN_HISTORY_RETENTION_DAYS = 366;
/** Device list entries, imported legacy rows included (device_sessions): 90 days. */
export const DEVICE_SESSION_RETENTION_DAYS = 90;
/** Notifications: 6 months. */
export const NOTIFICATION_RETENTION_DAYS = 184;
/** Support tickets, with their replies and report rows: 2 years after they were closed. */
export const CLOSED_TICKET_RETENTION_DAYS = 731;
/**
 * Staff applications (staff_applications), with their player votes and the
 * ticket each points at: 366 days after the application was decided
 * (orchestrator decision, 7 Dec 2026). Undecided applications stay.
 */
export const DECIDED_APPLICATION_RETENTION_DAYS = 366;
/**
 * Open support tickets with no reply from anyone (author, staff or anyone
 * else) for 12 months are closed (CEO decision, 7 Dec 2026), not deleted: the
 * close starts their 2 years (CLOSED_TICKET_RETENTION_DAYS).
 */
export const IDLE_TICKET_CLOSE_DAYS = 366;

/** A requested cutoff is younger than the period allows, or not a date. */
export class RetentionFloorError extends Error {
	constructor(collection: string, requested: Date, floor: Date) {
		super(
			`retention: refusing cutoff ${String(requested)} for ${collection}: it must be ${floor.toISOString()} or older`
		);
		this.name = "RetentionFloorError";
	}
}

/**
 * The cutoff for a period of `days`: rows older than it may go. Defaults to
 * exactly `days` before the real clock; `requested` may only move it further
 * back. The clock is read here on purpose (no injected "now"), so no caller
 * can shift the floor forward.
 */
export function retentionCutoff(
	collection: string,
	days: number,
	requested?: Date
): Date {
	if (!Number.isInteger(days) || days < 1) {
		throw new Error(`retention: invalid period ${days} for ${collection}`);
	}
	const floor = new Date(Date.now() - days * DAY_MS);
	if (requested === undefined) {
		return floor;
	}
	if (
		!(requested instanceof Date) ||
		Number.isNaN(requested.getTime()) ||
		requested.getTime() > floor.getTime()
	) {
		throw new RetentionFloorError(collection, requested, floor);
	}
	return requested;
}
