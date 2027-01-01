// The network Overcharge Storm (#1973): for a few minutes Overclocked,
// Australium and Cursed robots come far more often, on every Titan server at
// the same moment. The API plans a day's Storms once and stores them
// (apps/server services/storms), so a later change of the settings or of the
// player counts never moves a Storm that was already told.
//
//   GET   /api/events/storms            public  what is on, and what comes in 24 h
//   GET   /api/admin/storms             admin   settings, hours, Storms of the week
//   PATCH /api/admin/storms/settings    admin   on or off, times a day, length, gap
//   POST  /api/admin/storms/start       admin   one more Storm, after the notice
//   POST  /api/admin/storms/:id/cancel  admin   call one off, or end a running one
//
// Game servers read the same Storms at `GET /api/game/v1/storms`
// (@hype/game-contract). `kind` leaves room for another network event.
import { z } from "zod";

export const STORM_KINDS = ["overcharge"] as const;
export type StormKind = (typeof STORM_KINDS)[number];

export const STORM_LABEL = "Overcharge Storm";

/** Minutes between "a Storm is coming" and its start; also what a staff start waits. */
export const STORM_NOTICE_MINUTES = 10;

export const STORM_LIMITS = {
	gapMinutes: { max: 240, min: 30 },
	minutes: { max: 60, min: 5 },
	perDay: { max: 12, min: 0 },
} as const;

/** Planned Storms: `ocs-20261225-1`; staff starts: `staff-20261225-1`. */
export const STORM_ID_RE = /^(?:ocs|staff)-\d{8}-\d{1,4}$/u;

const whole = ({ max, min }: { max: number; min: number }) =>
	z.number().int().min(min).max(max);

export const stormSettingsSchema = z.object({
	enabled: z.boolean(),
	/** Minutes between the end of one Storm and the start of the next, at least. */
	gapMinutes: whole(STORM_LIMITS.gapMinutes),
	/** Minutes one Storm lasts. */
	minutes: whole(STORM_LIMITS.minutes),
	/** Planned Storms each UTC day. */
	perDay: whole(STORM_LIMITS.perDay),
});
export type StormSettings = z.infer<typeof stormSettingsSchema>;

/** PATCH /api/admin/storms/settings (admin). */
export const stormSettingsSaveSchema = stormSettingsSchema.extend({
	/**
	 * The settings the form started from. With them only what differs from
	 * them is saved, and a setting somebody else changed meanwhile refuses the
	 * save: 409 CHANGED_MEANWHILE.
	 */
	seen: stormSettingsSchema.optional(),
});
export type StormSettingsSave = z.infer<typeof stormSettingsSaveSchema>;

export const DEFAULT_STORM_SETTINGS: StormSettings = {
	enabled: true,
	gapMinutes: 30,
	minutes: 15,
	perDay: 4,
};

export const stormSchema = z.object({
	/** ISO times. */
	endsAt: z.string(),
	id: z.string(),
	kind: z.enum(STORM_KINDS),
	startsAt: z.string(),
});
export type Storm = z.infer<typeof stormSchema>;

/** `GET /api/events/storms`. */
export const stormsAnswerSchema = z.object({
	active: stormSchema.nullable(),
	/** The API's clock, so a countdown is right on a PC whose clock is not. */
	now: z.string(),
	/** Storms that start in the next 24 hours, soonest first. */
	upcoming: z.array(stormSchema),
});
export type StormsAnswer = z.infer<typeof stormsAnswerSchema>;

export const STORM_STATES = [
	"cancelled",
	"over",
	"running",
	"upcoming",
] as const;
export type StormState = (typeof STORM_STATES)[number];

export const staffStormSchema = stormSchema.extend({
	/** Started by staff, not by the day's plan. */
	byStaff: z.boolean(),
	state: z.enum(STORM_STATES),
});
export type StaffStorm = z.infer<typeof staffStormSchema>;

/** One UTC hour as the plan sees it. */
export const stormHourSchema = z.object({
	hour: z.number().int().min(0).max(23),
	/** People on all servers together in this hour, the average of 28 days. */
	players: z.number(),
	/** One of the 12 hours with the fewest people: most Storms start in these. */
	quiet: z.boolean(),
});
export type StormHour = z.infer<typeof stormHourSchema>;

/** `GET /api/admin/storms`, and the answer of every change. */
export const staffStormsSchema = z.object({
	hours: z.object({
		weekday: z.array(stormHourSchema),
		weekend: z.array(stormHourSchema),
	}),
	now: z.string(),
	settings: stormSettingsSchema,
	/** The last 7 days and everything planned, newest first. */
	storms: z.array(staffStormSchema),
});
export type StaffStorms = z.infer<typeof staffStormsSchema>;

export const stormIdParamSchema = z.object({
	id: z.string().regex(STORM_ID_RE, "Unknown Storm"),
});
