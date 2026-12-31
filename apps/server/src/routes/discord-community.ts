// What the Discord presence service asks for the community server: which
// members should have which roles, the roles it makes for the Maniac titles,
// credits for activity, and which messages have a starboard post. Mounted under
// /api/discord/bot behind the bot's token (./discord.ts). Roles and credits
// answer enabled false, and do nothing, until their setting is there
// (services/discord-bot/community-settings.ts). Discord ids
// travel in bodies only, so no URL or request log names a member.
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import { type AppEnv, validate } from "../lib/http";
import { logEvent } from "../lib/request-log";
import { describe } from "../lib/route-meta";
import { payActivity } from "../services/discord-bot/activity-credits";
import {
	managedRoles,
	parseActivityRates,
	parseRoleRules,
	type RoleRules,
	type Setting,
} from "../services/discord-bot/community-settings";
import {
	maniacRoleWork,
	recordManiacRole,
	withManiacRoles,
} from "../services/discord-bot/maniac-roles";
import {
	checkRolesOfJoined,
	dueMembers,
	recordRoleCheck,
} from "../services/discord-bot/role-sync";
import { starPost } from "../services/discord-bot/star-posts";

const snowflake = z.string().regex(/^\d{15,22}$/);
/** Members one activity report may name. */
const MAX_USERS = 200;

// Read when they are used, not once at load: test files that share a process
// each bring their own settings (testing/live-env.ts, #3214).
const roleSetting = () => parseRoleRules(ENV.DISCORD_ROLE_RULES);
const rateSetting = () => parseActivityRates(ENV.DISCORD_ACTIVITY_CREDITS);
const settingValue = <T>(setting: Setting<T>): T | null =>
	"value" in setting ? setting.value : null;
const roleRules = () => settingValue(roleSetting());

/** The role sync is on (routes/discord.ts tells it about unlinks then). */
export const rolesEnabled = (): boolean => roleRules() !== null;

/** Boot warnings for a setting that was refused. Never holds its value. */
export function reportDiscordCommunityConfig(): void {
	for (const [name, setting] of [
		["DISCORD_ROLE_RULES", roleSetting()],
		["DISCORD_ACTIVITY_CREDITS", rateSetting()],
	] as const) {
		if ("problem" in setting) {
			logEvent("warn", {
				action: "discord.config",
				message: `${name} is off: ${setting.problem}`,
			});
		}
	}
}

const rolesDueSchema = z.object({
	enabled: z.boolean(),
	managed: z.array(z.string()).describe("Every role the bot looks after"),
	maniac: z
		.object({
			check: z
				.array(z.object({ roleId: z.string(), title: z.string() }))
				.describe("Roles the bot made: are they still there?"),
			make: z
				.array(
					z.object({
						color: z.number().int(),
						name: z.string(),
						since: z.number().describe("When it was first asked for (unix ms)"),
						title: z.string(),
					})
				)
				.describe("Roles to make, without permissions"),
		})
		.optional()
		.describe("Work on the Maniac roles; left out when there is none"),
	members: z.array(
		z.object({
			discordId: z.string(),
			roles: z.array(z.string()).describe("The managed roles to have"),
		})
	),
});

async function rolesDue(
	setting: RoleRules
): Promise<z.infer<typeof rolesDueSchema>> {
	const rules = await withManiacRoles(setting);
	const [members, maniac] = await Promise.all([
		dueMembers(rules),
		maniacRoleWork(setting),
	]);
	return {
		enabled: true,
		managed: managedRoles(rules),
		members,
		...(maniac ? { maniac } : {}),
	};
}

export const discordCommunityRoutes = (auth: string) =>
	new Hono<AppEnv>()
		.post(
			"/roles/due",
			describe({
				description: `${auth} Up to 25 members whose roles are to be compared with Discord now, with the roles each should have. A member without any is to lose every managed role. They stay due until reported. maniac names the Discord roles of the Maniac titles to make or look after. enabled is false while no role rules are set.`,
				response: rolesDueSchema,
				summary: "Members whose Discord roles are due for a check",
				tags: ["discord"],
			}),
			async (c) => {
				const rules = roleRules();
				return c.json(
					rules
						? await rolesDue(rules)
						: { enabled: false, managed: [], members: [] }
				);
			}
		)
		.post(
			"/roles/report",
			describe({
				description: `${auth} Reports one member: ok (roles are as they should be), absent (not in the server) or failed (Discord refused), and how many managed roles they hold now. With their Discord name, the link takes it over.`,
				response: z.object({ enabled: z.boolean() }),
				summary: "Report one member's Discord role check",
				tags: ["discord"],
			}),
			validate(
				"json",
				z.object({
					discordId: snowflake,
					held: z.number().int().min(0).max(250),
					outcome: z.enum(["ok", "absent", "failed"]),
					username: z.string().min(1).max(64).optional(),
				})
			),
			async (c) => {
				const rules = roleRules();
				if (rules) {
					await recordRoleCheck(rules, c.req.valid("json"));
				}
				return c.json({ enabled: rules !== null });
			}
		)
		.post(
			"/roles/joined",
			describe({
				description: `${auth} Someone joined the server: when they are a member whose roles are looked after, they are due at once. Anyone else changes nothing.`,
				response: z.object({ enabled: z.boolean() }),
				summary: "Check a member's Discord roles after they join",
				tags: ["discord"],
			}),
			validate("json", z.object({ discordId: snowflake })),
			async (c) => {
				const enabled = rolesEnabled();
				if (enabled) {
					await checkRolesOfJoined(c.req.valid("json").discordId);
				}
				return c.json({ enabled });
			}
		)
		.post(
			"/roles/maniac",
			describe({
				description: `${auth} Reports one role of a Maniac title that /roles/due named: made (with its new id), kept (still there) or gone (deleted in Discord, so it is not given or made again).`,
				response: z.object({ enabled: z.boolean() }),
				summary: "Report one Discord role of a Maniac title",
				tags: ["discord"],
			}),
			validate(
				"json",
				z.object({
					roleId: snowflake,
					state: z.enum(["made", "kept", "gone"]),
					title: z.string().min(1).max(32),
				})
			),
			async (c) => {
				const enabled = rolesEnabled();
				if (enabled) {
					await recordManiacRole(c.req.valid("json"));
				}
				return c.json({ enabled });
			}
		)
		.post(
			"/activity",
			describe({
				description: `${auth} Credits for the members who wrote in the server in one five minute slot (slot = unix time / 300, rounded down). Each slot pays a linked player once, up to the daily cap; a slot more than an hour old pays nothing. credited is how many players got credits. enabled is false while no rates are set.`,
				response: z.object({ credited: z.number(), enabled: z.boolean() }),
				summary: "Credits for activity in the Discord server",
				tags: ["discord"],
			}),
			validate(
				"json",
				z.object({
					slot: z.number().int().positive(),
					users: z.array(snowflake).min(1).max(MAX_USERS),
				})
			),
			async (c) => {
				const { slot, users } = c.req.valid("json");
				const rates = settingValue(rateSetting());
				return c.json({
					credited: rates ? await payActivity(rates, slot, users) : 0,
					enabled: rates !== null,
				});
			}
		)
		.post(
			"/starboard/post",
			describe({
				description: `${auth} Which starboard post a message got. With postId it is written down first: the id of the new post, or null once staff deleted it. posted is false for a message that never got one.`,
				response: z.object({
					posted: z.boolean(),
					postId: z.string().nullable(),
				}),
				summary: "The starboard post of a Discord message",
				tags: ["discord"],
			}),
			validate(
				"json",
				z.object({
					messageId: snowflake,
					postId: snowflake.nullable().optional(),
				})
			),
			async (c) => {
				const { messageId, postId } = c.req.valid("json");
				return c.json(await starPost(messageId, postId));
			}
		);
