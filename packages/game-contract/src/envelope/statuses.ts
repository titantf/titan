// Outcome vocabulary of `POST /events:batch` (§5.2): the per-event statuses,
// the subset stored on `GameEvent`, and the foundation's error codes.

/** Per-event statuses returned by `POST /events:batch` (§5.2). */
export const EVENT_STATUSES = [
	"applied",
	"duplicate",
	"rejected",
	"retry",
	"expired",
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** Statuses stored on `GameEvent` (terminal). `duplicate` and `retry` are never stored. */
export const STORED_STATUSES = ["applied", "rejected", "expired"] as const;
export type StoredStatus = (typeof STORED_STATUSES)[number];

/** Machine-readable codes the foundation emits. Domains add their own business codes. */
export const ERROR_CODES = [
	// envelope / registry
	"INVALID_ENVELOPE",
	"UNKNOWN_TYPE",
	"FORBIDDEN_TYPE",
	"UNSUPPORTED_VERSION",
	"INVALID_PAYLOAD",
	"INVALID_RESULT",
	"PAYLOAD_TOO_LARGE",
	"CONFLICT",
	// ordering / time
	"GAP",
	"BLOCKED_BY_PREVIOUS",
	"CLOCK_SKEW",
	"CLOCK_REGRESSION",
	"EXPIRED",
	"DEADLINE",
	// presence / trust
	"NOT_PRESENT",
	"PRESENCE_UNCORROBORATED",
	"PRESENCE_CONFLICT",
	"DEV_STEAMID_NOT_ALLOWED",
	"INVALID_STEAMID",
	"RATE_LIMITED",
	"BUDGET_EXCEEDED",
	"SUSPENDED",
	// install
	"INSTALL_BOUND",
	"BOOT_SUPERSEDED",
	"INSTALL_LIMIT",
	"SEQ_REWIND",
	// transient / internal
	"WRITE_CONFLICT",
	"DEPENDENCY_DOWN",
	"INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
