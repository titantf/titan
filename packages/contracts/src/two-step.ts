// Two-step sign-in for the team (#484): an authenticator app or a passkey on
// top of Steam, one-time recovery codes, and "confirm it's you" before
// critical staff actions. Shared by the API, the web and the launcher.
// Dependency-free, so it can sit in every client bundle.

/** 403: this staff account has no second step yet and must set one up. */
export const TWO_STEP_SETUP_CODE = "TWO_STEP_SETUP";
/** 403: confirm with the second step, then send the same request again. */
export const TWO_STEP_CONFIRM_CODE = "TWO_STEP_REQUIRED";
/** 403: a first method also needs the code from the account's own email. */
export const TWO_STEP_EMAIL_CODE = "TWO_STEP_EMAIL_NEEDED";

/** After one check, critical actions on that session stay quiet this long. */
export const TWO_STEP_QUIET_MINUTES = 30;
/** A check opens the admin pages on that session for this long. */
export const TWO_STEP_SESSION_DAYS = 14;

/** Authenticator app codes: RFC 6238 defaults, which every app supports. */
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;

/** The one-time code in the setup email works this long. */
export const SETUP_EMAIL_MINUTES = 15;
/** After it was used, that session may add its first method this long. */
export const SETUP_EMAIL_OPEN_MINUTES = 30;
/** A new setup email at most this often. */
export const SETUP_EMAIL_RESEND_SECONDS = 120;

/** Recovery codes: ten of XXXXX-XXXXX, without letters that look alike. */
export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const RECOVERY_CODE_HALF = 5;

/** Passkeys one account may have. */
export const PASSKEYS_MAX = 10;
export const PASSKEY_NAME_MAX = 40;

/**
 * Where a staff session stands:
 * - `ok`: confirmed on this session (or the rule is not switched on);
 * - `confirm`: set up, not confirmed on this session yet;
 * - `setup`: nothing set up yet, the person does it on the setup page.
 * Staff tools are closed in `confirm` and `setup`.
 */
export const STAFF_GATE_STATES = ["ok", "confirm", "setup"] as const;
export type StaffGateState = (typeof STAFF_GATE_STATES)[number];

/** `Me.twoStep`: only on staff accounts. */
export interface MeTwoStep {
	/** Since when it is required; null while it is not switched on. */
	enforceAt: string | null;
	/** The real role: `Me.user.role` is "user" while staff tools are closed. */
	role: string;
	state: StaffGateState;
}

/** What asked for the check. */
export const CONFIRM_REASONS = ["session", "critical", "always"] as const;
export type ConfirmReason = (typeof CONFIRM_REASONS)[number];

export const CONFIRM_METHODS = ["app", "passkey", "recovery"] as const;
export type ConfirmMethod = (typeof CONFIRM_METHODS)[number];

/** `error.details` of a `TWO_STEP_REQUIRED` answer. */
export interface ConfirmDetails {
	/**
	 * Send it back with the confirmation: an action that always asks is only
	 * opened by a check made for that action.
	 */
	action: string | null;
	/** What the account can confirm with. */
	methods: ConfirmMethod[];
	reason: ConfirmReason;
}

export interface TwoStepPasskey {
	createdAt: string;
	id: string;
	lastUsedAt: string | null;
	name: string;
}

/**
 * The code by email that a first method needs on top of the Steam sign-in:
 * - `needed`: ask for it with `POST /api/core/two-step/setup-email`;
 * - `sent`: waiting for the code from the mail, in the session that asked;
 * - `done`: this session may add its first method now.
 */
export const SETUP_EMAIL_STATES = ["needed", "sent", "done"] as const;
export type SetupEmailState = (typeof SETUP_EMAIL_STATES)[number];

export interface SetupEmail {
	/** Where it goes, with most of the name hidden. */
	address: string;
	/** A new mail can be asked for from then on; null when it can be now. */
	canSendAt: string | null;
	state: SetupEmailState;
}

/** `GET /api/core/two-step`. */
export interface TwoStepStatus {
	/** Authenticator app, null when none is set up. */
	app: { enabledAt: string } | null;
	/** Critical actions stay quiet until then on this session. */
	confirmedUntil: string | null;
	/**
	 * Only while a first method needs the code by email: null once a method is
	 * set up and for accounts without a confirmed email.
	 */
	email: SetupEmail | null;
	enforceAt: string | null;
	/** A first method needs a Steam sign-in from the last 10 minutes. */
	freshSignIn: boolean;
	passkeys: TwoStepPasskey[];
	/** One-time recovery codes; null before the first method. */
	recovery: { left: number; madeAt: string; total: number } | null;
	role: string;
	state: StaffGateState;
}

/** `POST /api/core/two-step/app/start`. */
export interface AppSetup {
	/** The key for apps that cannot scan, in groups of four. */
	key: string;
	qr: { rows: string[]; size: number };
	uri: string;
}

/** Answer of every change: codes are only in it when new ones were made. */
export interface TwoStepChanged {
	recoveryCodes: string[] | null;
	status: TwoStepStatus;
}

/** `POST /api/core/two-step/confirm`. */
export type ConfirmInput =
	| { action?: string | null; code: string; kind: "app" | "recovery" }
	| { action?: string | null; kind: "passkey"; response: unknown };

export interface ConfirmResult {
	confirmedUntil: string;
	/** Recovery codes left after this one; null when none was used. */
	recoveryLeft: number | null;
}

/** `POST /api/core/two-step/setup-email/confirm`. */
export interface SetupEmailConfirm {
	code: string;
}

/** Codes a refused check or setup answers with. */
export const WRONG_CODE = "WRONG_CODE";
export const TWO_STEP_LOCKED = "TWO_STEP_LOCKED";

/** Two-step refusals: the same request works after the setup or the check. */
export const TWO_STEP_REFUSALS: readonly string[] = [
	TWO_STEP_SETUP_CODE,
	TWO_STEP_CONFIRM_CODE,
	TWO_STEP_EMAIL_CODE,
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** An API error says: set up two-step sign-in first. */
export const isSetupNeeded = (error: unknown): boolean =>
	isRecord(error) && error.code === TWO_STEP_SETUP_CODE;

/**
 * The confirmation an API error asks for, or null for every other error.
 * Reads any error with `code` and `details` (`ApiError` of http-client.ts).
 */
export function confirmDetailsOf(error: unknown): ConfirmDetails | null {
	if (!(isRecord(error) && error.code === TWO_STEP_CONFIRM_CODE)) {
		return null;
	}
	const details = isRecord(error.details) ? error.details : {};
	const methods = Array.isArray(details.methods) ? details.methods : [];
	return {
		action: typeof details.action === "string" ? details.action : null,
		methods: CONFIRM_METHODS.filter((m) => methods.includes(m)),
		reason: CONFIRM_REASONS.find((r) => r === details.reason) ?? "critical",
	};
}
