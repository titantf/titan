// Request bodies and response schemas of /api/core/two-step (./two-step.ts).
// The types clients use are in @hype/contracts/two-step.
import {
	SETUP_EMAIL_STATES,
	STAFF_GATE_STATES,
} from "@hype/contracts/two-step";
import { z } from "zod";

export const twoStepStatusSchema = z.object({
	app: z.object({ enabledAt: z.string() }).nullable(),
	confirmedUntil: z
		.string()
		.nullable()
		.describe("Critical actions stay quiet until then on this session"),
	email: z
		.object({
			address: z.string().describe("Where it goes, mostly hidden"),
			canSendAt: z
				.string()
				.nullable()
				.describe("A new mail can be asked for from then on; null = now"),
			state: z.enum(SETUP_EMAIL_STATES),
		})
		.nullable()
		.describe(
			"The code by email a first method needs; null when none is needed"
		),
	enforceAt: z
		.string()
		.nullable()
		.describe("Since when staff need a second step; null while switched off"),
	freshSignIn: z
		.boolean()
		.describe("Signed in with Steam in the last 10 minutes"),
	passkeys: z.array(
		z.object({
			createdAt: z.string(),
			id: z.string(),
			lastUsedAt: z.string().nullable(),
			name: z.string(),
		})
	),
	recovery: z
		.object({
			left: z.number().int(),
			madeAt: z.string(),
			total: z.number().int(),
		})
		.nullable(),
	role: z.string(),
	state: z.enum(STAFF_GATE_STATES),
});

export const changedSchema = z.object({
	recoveryCodes: z
		.array(z.string())
		.nullable()
		.describe("New one-time codes, shown once; null when none were made"),
	status: twoStepStatusSchema,
});

export const appSetupSchema = z.object({
	key: z.string(),
	qr: z.object({ rows: z.array(z.string()), size: z.number().int() }),
	uri: z.string(),
});

export const confirmResultSchema = z.object({
	confirmedUntil: z.string(),
	recoveryLeft: z.number().int().nullable(),
});

export const optionsSchema = z
	.record(z.string(), z.unknown())
	.describe("WebAuthn options in JSON form, for navigator.credentials");

export const typedCode = z.string().trim().min(1).max(32);
/** The browser's answer; every field is checked by the WebAuthn library. */
export const passkeyAnswer = z.looseObject({
	id: z.string().min(1).max(1500),
	response: z.record(z.string(), z.unknown()),
	type: z.literal("public-key"),
});
const action = z.string().max(300).nullish();

export const confirmBody = z.discriminatedUnion("kind", [
	z.object({ action, code: typedCode, kind: z.literal("app") }),
	z.object({ action, code: typedCode, kind: z.literal("recovery") }),
	z.object({ action, kind: z.literal("passkey"), response: passkeyAnswer }),
]);
