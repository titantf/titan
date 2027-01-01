// Login with Titan (#539): apps players register, and the apps a player is
// connected to. Routes: /api/oauth-apps.
import { z } from "zod";

import { cleanGuildText } from "./guilds-limits";
import {
	appWebsiteProblem,
	OAUTH_APP_NAME_MAX,
	OAUTH_APP_NAME_MIN,
	OAUTH_APP_REDIRECTS_MAX,
	OAUTH_APP_URL_MAX,
	redirectUriProblem,
} from "./oauth-apps-limits";

const website = z
	.url()
	.max(OAUTH_APP_URL_MAX)
	.superRefine((value, ctx) => {
		const message = appWebsiteProblem(value);
		if (message) {
			ctx.addIssue({ code: "custom", message });
		}
	});

const redirectUri = z
	.url()
	.max(OAUTH_APP_URL_MAX)
	.superRefine((value, ctx) => {
		const message = redirectUriProblem(value);
		if (message) {
			ctx.addIssue({ code: "custom", message });
		}
	});

/** Stored clean, so what a player reads on the consent page is all there is. */
const name = z
	.string()
	.overwrite(cleanGuildText)
	.min(OAUTH_APP_NAME_MIN)
	.max(OAUTH_APP_NAME_MAX);
const redirectUris = z
	.array(redirectUri)
	.min(1)
	.max(OAUTH_APP_REDIRECTS_MAX)
	.refine((list) => new Set(list).size === list.length, {
		error: "Each address only once.",
	});

export const oauthAppCreateSchema = z.strictObject({
	name,
	redirectUris,
	website,
});
export type OauthAppCreate = z.infer<typeof oauthAppCreateSchema>;

export const oauthAppUpdateSchema = z
	.strictObject({
		name: name.optional(),
		redirectUris: redirectUris.optional(),
		website: website.optional(),
	})
	.refine((body) => Object.keys(body).length > 0, {
		error: "Send at least one field to change.",
	});
export type OauthAppUpdate = z.infer<typeof oauthAppUpdateSchema>;

export const oauthAppSchema = z.object({
	clientId: z.string(),
	createdAt: z.string(),
	/** Turned off by Titan: nobody can sign in with it and its token reads nothing. */
	disabled: z.boolean(),
	name: z.string(),
	/** Players who share with it now. */
	players: z.number().int(),
	redirectUris: z.array(z.string()),
	website: z.string(),
});
export type OauthApp = z.infer<typeof oauthAppSchema>;

export const oauthAppListSchema = z.object({
	apps: z.array(oauthAppSchema),
	max: z.number().int(),
});
export type OauthAppList = z.infer<typeof oauthAppListSchema>;

/** The only answers that hold a secret; it is stored as a hash. */
export const oauthAppSecretSchema = z.object({
	app: oauthAppSchema,
	clientSecret: z.string(),
});
export type OauthAppSecret = z.infer<typeof oauthAppSecretSchema>;

const ownerSchema = z.object({
	name: z.string(),
	steamId: z.string(),
});

/** What the consent page says about the app that asks. */
export const oauthConsentInfoSchema = z.object({
	app: z.object({
		clientId: z.string(),
		name: z.string(),
		owner: ownerSchema.nullable(),
		website: z.string(),
	}),
	/** What the site would receive about the signed-in player. */
	player: z.object({
		avatar: z.string().nullable(),
		name: z.string(),
		steamId: z.string().nullable(),
	}),
});
export type OauthConsentInfo = z.infer<typeof oauthConsentInfoSchema>;

export const connectedAppSchema = z.object({
	clientId: z.string(),
	connectedAt: z.string(),
	name: z.string(),
	/** Name and avatar too, not only the Steam ID. */
	sharesProfile: z.boolean(),
	website: z.string(),
});
export type ConnectedApp = z.infer<typeof connectedAppSchema>;

export const connectedAppListSchema = z.object({
	apps: z.array(connectedAppSchema),
});
export type ConnectedAppList = z.infer<typeof connectedAppListSchema>;
