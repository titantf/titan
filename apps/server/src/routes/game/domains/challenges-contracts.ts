// Game domain router: challenges-contracts — owned by the challenges-contracts domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /challenges/catalog               enabled challenge categories and sets (ETag/304)
//   GET /contracts/offers                 live contract offers grouped by contract, authors
//   GET /contracts/offers/:contractId     one offered contract with objectives and rewards
import { createHash } from "node:crypto";

import { ObjectIdString } from "@hype/game-contract";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";

import { notFound, validate } from "../../../lib/http";
import { challengeCatalog } from "../../../services/game/challenges-contracts/challenges";
import {
	contractOfferDetail,
	contractOffers,
} from "../../../services/game/challenges-contracts/contract-offers";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";

const etagOf = (body: string) =>
	`W/"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;

function jsonWithEtag(c: Context<GameEnv>, value: unknown) {
	const body = JSON.stringify(value);
	const etag = etagOf(body);
	c.header("ETag", etag);
	if (c.req.header("if-none-match") === etag) {
		return c.body(null, 304);
	}
	c.header("content-type", "application/json");
	return c.body(body);
}

export const challengesContractsGameRoutes = new Hono<GameEnv>()
	.get(
		"/challenges/catalog",
		perServerLimit("game.challenges.catalog", 300),
		async (c) => jsonWithEtag(c, await challengeCatalog())
	)
	.get(
		"/contracts/offers",
		perServerLimit("game.contracts.offers", 300),
		async (c) => jsonWithEtag(c, await contractOffers())
	)
	.get(
		"/contracts/offers/:contractId",
		perServerLimit("game.contracts.offer", 300),
		validate("param", z.object({ contractId: ObjectIdString })),
		async (c) => {
			const detail = await contractOfferDetail(c.req.valid("param").contractId);
			if (!detail) {
				throw notFound("This contract is not available right now.");
			}
			return jsonWithEtag(c, detail);
		}
	);
