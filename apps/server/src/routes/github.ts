// Work package: github
//
// The GitHub webhook of the Contributor badge. Mounted at /api/github.
//
//   POST /webhook   GitHub's `pull_request` deliveries (organisation webhook)
//
// Off until GITHUB_WEBHOOK_SECRET is set to at least 32 characters: every
// request is then answered 401, the same as a wrong signature.
// No session and no cookie is read: the only credential is the HMAC of the
// raw body in X-Hub-Signature-256 (services/github/webhook.ts says what is
// trusted and how replays are refused). The path is exempt from the origin
// check for cookie-less requests only (lib/http.ts `csrf`).
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import { badRequest, unauthorized } from "../lib/errors";
import { type AppEnv, rateLimit } from "../lib/http";
import { describe, documentAuth } from "../lib/route-meta";
import {
	githubSignatureValid,
	handlePullRequestEvent,
	releaseDelivery,
	takeDelivery,
	usableWebhookSecret,
} from "../services/github/webhook";

const secret = usableWebhookSecret(ENV.GITHUB_WEBHOOK_SECRET);

/** GitHub sends a GUID; anything else is not a delivery. */
const DELIVERY_RE = /^[0-9a-fA-F-]{16,64}$/;
const EVENT_RE = /^[a-z_]{1,40}$/;

const webhookResponse = z.object({
	status: z.enum(["pong", "duplicate", "recorded", "not_linked", "ignored"]),
});

function parseJson(rawBody: string): unknown {
	let payload: unknown;
	try {
		payload = JSON.parse(rawBody);
	} catch {
		payload = undefined;
	}
	if (payload === undefined) {
		throw badRequest("Body is not JSON");
	}
	return payload;
}

export const githubRoutes = new Hono<AppEnv>().post(
	"/webhook",
	describe({
		description:
			"Called by GitHub only (the organisation webhook, content type application/json, event Pull requests). The body is accepted when X-Hub-Signature-256 is the HMAC-SHA256 of the raw body with the shared secret. A merged pull request into the default branch of a public repository gives its author the Contributor badge when that GitHub account is linked to a player. A delivery is acted on once. While the webhook is switched off every request is answered 401.",
		errors: [{ code: "UNAUTHORIZED", status: 401 }],
		response: webhookResponse,
		summary: "GitHub webhook of the Contributor badge",
		tags: ["github"],
	}),
	documentAuth({ role: "github-webhook", schemes: ["github"] }),
	// Before the signature check, so guesses are limited too.
	rateLimit({
		by: "ip",
		key: "github.webhook",
		max: 120,
		store: "memory",
		windowMs: 60_000,
	}),
	async (c) => {
		const rawBody = await c.req.text();
		const signature = c.req.header("x-hub-signature-256");
		if (!(secret && githubSignatureValid(secret, rawBody, signature))) {
			throw unauthorized("Invalid signature");
		}
		const deliveryId = c.req.header("x-github-delivery") ?? "";
		const event = c.req.header("x-github-event") ?? "";
		if (!(DELIVERY_RE.test(deliveryId) && EVENT_RE.test(event))) {
			throw badRequest("Missing delivery headers");
		}
		if (event === "ping") {
			return c.json({ status: "pong" as const });
		}
		if (event !== "pull_request") {
			return c.json({ status: "ignored" as const });
		}
		const payload = parseJson(rawBody);
		if (!(await takeDelivery(deliveryId, event, rawBody))) {
			return c.json({ status: "duplicate" as const });
		}
		try {
			return c.json({ status: await handlePullRequestEvent(payload) });
		} catch (error) {
			// Not handled: forget it, so GitHub's redelivery is taken.
			await releaseDelivery(deliveryId);
			throw error;
		}
	}
);
