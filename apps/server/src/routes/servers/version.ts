// Plugin versioning (legacy `updates` + update_patchnumber.php CI hook).
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import type { AppEnv } from "../../lib/http";
import { badRequest, safeEqual, unauthorized, validate } from "../../lib/http";
import { describe, documentAuth } from "../../lib/route-meta";
import {
	getServersConfig,
	hexColor,
	postWebhook,
} from "../../services/servers/discord";
import { setGameVersion } from "../../services/servers/game";

const part = z.coerce.number().int().min(0).max(1_000_000);

export const versionSchema = z.object({
	build: part,
	buildName: z.string().trim().max(64).default(""),
	commit: z.string().trim().max(64).default(""),
	major: part,
	minor: part,
	required: z.boolean().default(false),
	revision: part,
});

/** Legacy "New Patch" Discord embed (color #11D76E). */
export function patchMessage(version: string, required: boolean) {
	return {
		embeds: [
			{
				color: hexColor("#11D76E"),
				description: required
					? `A new server patch has been released. It could take up to an hour for the build to be propagated to all servers. All game servers will be forced to update to Patch ${version} as this is a required patch.`
					: `A new server patch has been released. It could take up to an hour for the build to be propagated to all servers. When the servers are empty, they will now attempt to update to Patch ${version} automatically.`,
				title: "New Patch",
			},
		],
	};
}

export async function announcePatch(v: { required: boolean; version: string }) {
	const config = await getServersConfig();
	if (!config.patchWebhookUrl) {
		return false;
	}
	return postWebhook(
		config.patchWebhookUrl,
		patchMessage(v.version, v.required),
		fetch,
		"servers.patch"
	);
}

/**
 * POST /api/servers/version/ci — CI hook (Bearer CI_PATCH_SECRET):
 * { patchno: "major.minor.revision.build", name, commit, required: "0"|"1" }.
 */
const versionCiResponse = z.object({
	announced: z.boolean().describe("Posted to the patch Discord webhook"),
	build: z.number().int(),
	buildName: z.string(),
	commit: z.string(),
	major: z.number().int(),
	minor: z.number().int(),
	required: z.boolean(),
	revision: z.number().int(),
	updatedAt: z.string().nullable(),
});

export const versionRoutes = new Hono<AppEnv>().post(
	"/ci",
	describe({
		description: "CI hook: `Authorization: Bearer $CI_PATCH_SECRET`.",
		errors: [{ code: "UNAUTHORIZED", status: 401 }],
		response: versionCiResponse,
		summary: "Publish a plugin build as the current game version",
	}),
	documentAuth({ role: "ci", schemes: ["bearer"] }),
	(c, next) => {
		const header = c.req.header("authorization") ?? "";
		const token = header.startsWith("Bearer ") ? header.slice(7) : "";
		if (
			!(token && ENV.CI_PATCH_SECRET && safeEqual(token, ENV.CI_PATCH_SECRET))
		) {
			throw unauthorized("Invalid CI token");
		}
		return next();
	},
	validate(
		"json",
		z.object({
			commit: z.string().trim().max(64).default(""),
			name: z.string().trim().max(64).default(""),
			patchno: z
				.string()
				.regex(/^\d+\.\d+\.\d+\.\d+$/u, "major.minor.revision.build"),
			required: z.union([z.boolean(), z.enum(["0", "1"])]),
		})
	),
	async (c) => {
		const body = c.req.valid("json");
		const [major, minor, revision, build] = body.patchno.split(".").map(Number);
		if ([major, minor, revision, build].some((n) => n === undefined)) {
			throw badRequest("Invalid patch number");
		}
		const required = body.required === true || body.required === "1";
		const version = await setGameVersion({
			build: build ?? 0,
			buildName: body.name,
			commit: body.commit,
			major: major ?? 0,
			minor: minor ?? 0,
			required,
			revision: revision ?? 0,
		});
		const announced = await announcePatch(version);
		return c.json({ ...version, announced });
	}
);
