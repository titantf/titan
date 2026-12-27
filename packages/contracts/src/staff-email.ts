// Staff email addresses (/api/admin/email, Admin → People → Staff email):
// every admin may have one handle@titan.tf that Cloudflare Email Routing
// forwards to an inbox of their own. Inbound forwarding only: nothing here
// sends mail. The server documents its routes with these schemas; the admin
// panel imports the rules and types.
import { z } from "zod";

/** Lowest site role that gets an address (owners are root, above admin). */
export const STAFF_EMAIL_MIN_ROLE = "admin" as const;

export const STAFF_EMAIL_HANDLE_MIN = 2;
export const STAFF_EMAIL_HANDLE_MAX = 32;
/** Cloudflare caps a rule's matcher and an action's address at 90 characters. */
export const STAFF_EMAIL_DESTINATION_MAX = 90;

/**
 * Handles nobody gets: role mailboxes (RFC 2142 and the usual team ones).
 * Handles that a Cloudflare rule hype did not create already uses are
 * blocked too, by the server, from the live rule list.
 */
export const STAFF_EMAIL_RESERVED = [
	"abuse",
	"admin",
	"administrator",
	"billing",
	"dmarc",
	"help",
	"hostmaster",
	"info",
	"legal",
	"mail",
	"no-reply",
	"noreply",
	"postmaster",
	"privacy",
	"root",
	"security",
	"staff",
	"support",
	"team",
	"webmaster",
] as const;

const RESERVED = new Set<string>(STAFF_EMAIL_RESERVED);

/** a-z 0-9 . - _, starting and ending with a letter or digit. */
const HANDLE_RE = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;
const DOUBLE_DOT = /\.\./;

/** Trimmed and lower-cased; a pasted "@titan.tf" ending is dropped. */
export function normalizeStaffHandle(raw: string, domain?: string): string {
	let handle = raw.trim().toLowerCase();
	if (domain && handle.endsWith(`@${domain.toLowerCase()}`)) {
		handle = handle.slice(0, -(domain.length + 1));
	}
	return handle;
}

/** Why a (normalized) handle cannot be used, or null when it can. */
export function staffHandleProblem(handle: string): string | null {
	if (handle.length < STAFF_EMAIL_HANDLE_MIN) {
		return `A handle has at least ${STAFF_EMAIL_HANDLE_MIN} characters.`;
	}
	if (handle.length > STAFF_EMAIL_HANDLE_MAX) {
		return `A handle has at most ${STAFF_EMAIL_HANDLE_MAX} characters.`;
	}
	if (!HANDLE_RE.test(handle)) {
		return "Use lower-case letters, digits, dots, dashes and underscores, starting and ending with a letter or digit.";
	}
	if (DOUBLE_DOT.test(handle)) {
		return "Two dots in a row are not allowed in an address.";
	}
	if (RESERVED.has(handle)) {
		return `${handle} is kept for a team mailbox.`;
	}
	return null;
}

export const isReservedStaffHandle = (handle: string): boolean =>
	RESERVED.has(handle);

/** "m***@gmail.com": for logs and lists that must not show the whole address. */
export function maskEmail(email: string): string {
	const at = email.lastIndexOf("@");
	if (at <= 0) {
		return "***";
	}
	return `${email[0]}***${email.slice(at)}`;
}

/** PUT /api/admin/email/me and /users/:userId */
export const staffEmailInputSchema = z.object({
	destination: z
		.string()
		.trim()
		.toLowerCase()
		.max(STAFF_EMAIL_DESTINATION_MAX)
		.pipe(z.email("Enter the address mail should go to")),
	handle: z
		.string()
		.trim()
		.min(1)
		.max(STAFF_EMAIL_HANDLE_MAX + 40),
});
export type StaffEmailInput = z.infer<typeof staffEmailInputSchema>;

/** DELETE of an address whose Cloudflare rule hype did not create (owners). */
export const staffEmailRemoveSchema = z.object({
	/** Required (true) when the rule was set up outside hype: it is deleted from Cloudflare. */
	deleteOutsideRule: z.boolean().optional(),
});

/** POST /api/admin/email/outside/:ruleId/link */
export const staffEmailLinkSchema = z.object({
	userId: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id"),
});

/** DELETE /api/admin/email/outside/:ruleId: the handle, typed again. */
export const staffEmailOutsideDeleteSchema = z.object({
	confirmHandle: z.string().trim().toLowerCase().min(1).max(90),
});

/**
 * Where an address stands:
 * - `active`: Cloudflare forwards handle@domain to the destination;
 * - `waiting`: the destination has not clicked Cloudflare's verification link;
 * - `needs_sync`: verified, but Cloudflare's rule is missing, off or out of
 *   date (a check turns it on);
 * - `outside_only`: a rule hype did not create, nothing for hype to do.
 */
export const STAFF_EMAIL_STATES = [
	"active",
	"waiting",
	"needs_sync",
	"outside_only",
] as const;
export type StaffEmailState = (typeof STAFF_EMAIL_STATES)[number];

/** How an address was tied to a staff member. */
export const STAFF_EMAIL_MATCHES = [
	"hype",
	"linked",
	"marker",
	"nickname",
	"name",
] as const;
export type StaffEmailMatch = (typeof STAFF_EMAIL_MATCHES)[number];

const iso = z.string().nullable();

export const staffEmailSchema = z.object({
	/** handle@domain */
	address: z.string(),
	/** True while hype keeps it (false: a matched rule hype only shows). */
	claimed: z.boolean(),
	canRemove: z.boolean(),
	destination: z.string(),
	/** What Cloudflare forwards now when it differs from the saved address. */
	forwarding: z
		.object({ destination: z.string().nullable(), handle: z.string() })
		.nullable(),
	handle: z.string(),
	match: z.enum(STAFF_EMAIL_MATCHES),
	/** `hype` created the rule; `outside`: it was set up by hand in Cloudflare. */
	origin: z.enum(["hype", "outside"]),
	ruleId: z.string().nullable(),
	state: z.enum(STAFF_EMAIL_STATES),
	updatedAt: iso,
	userId: z.string(),
	/** When the destination clicked Cloudflare's link; null = not yet. */
	verifiedAt: iso,
	/** False when Cloudflare has no such destination address (send the link again). */
	verificationSent: z.boolean(),
});
export type StaffEmail = z.infer<typeof staffEmailSchema>;

export const staffEmailMemberSchema = z.object({
	email: staffEmailSchema.nullable(),
	id: z.string(),
	image: z.string().nullable(),
	name: z.string(),
	nickname: z.string(),
	role: z.string(),
	steamId: z.string().nullable(),
});
export type StaffEmailMember = z.infer<typeof staffEmailMemberSchema>;

/** A Cloudflare rule on the domain that no admin's address accounts for (owners only). */
export const staffEmailOutsideRuleSchema = z.object({
	/** `forward`, `worker` or `drop`. */
	action: z.string(),
	address: z.string(),
	/** Forward target or Worker name; null for drop. */
	destination: z.string().nullable(),
	enabled: z.boolean(),
	handle: z.string(),
	/** Whether the handle could belong to an admin (not reserved, valid, a forward). */
	linkable: z.boolean(),
	name: z.string(),
	ruleId: z.string(),
	/** A staff member it looks like (same display name); null when nobody. */
	suggestion: z.object({ name: z.string(), userId: z.string() }).nullable(),
	verifiedAt: iso,
});
export type StaffEmailOutsideRule = z.infer<typeof staffEmailOutsideRuleSchema>;

export const staffEmailStatusSchema = z.object({
	configured: z.boolean(),
	domain: z.string(),
	/** Cloudflare's answer when it failed (token, network); null when fine. */
	error: z.string().nullable(),
	/** Why the feature is off (missing settings); null when configured. */
	reason: z.string().nullable(),
});
export type StaffEmailStatus = z.infer<typeof staffEmailStatusSchema>;

/** GET /api/admin/email */
export const staffEmailOverviewSchema = z.object({
	canManageAll: z.boolean(),
	/** Every admin and owner with their address (owners only, else empty). */
	members: z.array(staffEmailMemberSchema),
	mine: staffEmailSchema.nullable(),
	outside: z.array(staffEmailOutsideRuleSchema),
	status: staffEmailStatusSchema,
});
export type StaffEmailOverview = z.infer<typeof staffEmailOverviewSchema>;

/** Answer of every change: the address as it stands now (null after removal). */
export const staffEmailResultSchema = z.object({
	email: staffEmailSchema.nullable(),
});
export type StaffEmailResult = z.infer<typeof staffEmailResultSchema>;
