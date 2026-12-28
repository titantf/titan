// Work package: content — Titan custom content packs for Titan Desktop.
// Mounted at /api/content by ./index.ts.
//
//   GET    /packs                  published packs (no file lists);
//                                  `?targets=tf,pictures` picks install
//                                  targets — default `tf` only, so launchers
//                                  that predate targets never see a
//                                  `pictures` pack (they'd put it in TF2);
//                                  `collections` groups the listed packs of
//                                  one game mode (services/content/
//                                  collections.ts)
//   GET    /packs/:key/manifest    full manifest {files: [{path,size,sha256,url}]}
//                                  — strong ETag (hash of the exact body),
//                                  honours If-None-Match (304) before loading
//                                  the file list; rate limited per IP
//   POST   /upload-test            the launcher's upload test (#1928): reads the
//                                  body (256 KiB at most), keeps nothing
//   POST   /packs                  publish / replace a pack (admin)
//   DELETE /packs/:key             remove a pack (admin)
//
// Packs are produced by `apps/server/scripts/build-content-manifest.ts`.

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
	type AppEnv,
	HttpError,
	notFound,
	rateLimit,
	requireRole,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { collectionsFor } from "../services/content/collections";
import {
	etagMatches,
	packKeySchema,
	packListQuery,
	publishPackInput,
} from "../services/content/manifest";
import {
	deletePack,
	getManifestEtag,
	getManifestJson,
	listPacks,
	publishPack,
} from "../services/content/store";

const keyParam = z.object({ key: packKeySchema });
const LIST_CACHE = "public, max-age=60, stale-while-revalidate=300";
/** Always revalidated (cheap 304 via ETag), so it can't disagree with the list. */
const MANIFEST_CACHE = "no-cache";
const MAX_PUBLISH_BYTES = 16 * 1024 * 1024;
const uploadTestSchema = z.object({ bytes: z.number().int() });
/** Six tests in ten minutes: one is 17 pieces (PIECES in upload_test.rs, and the first). */
const UPLOAD_TEST_PIECES = 6 * 17;

export const contentRoutes = new Hono<AppEnv>()
	.get("/packs", validate("query", packListQuery), async (c) => {
		const packs = await listPacks(c.req.valid("query").targets);
		c.header("Cache-Control", LIST_CACHE);
		return c.json({ collections: collectionsFor(packs), packs });
	})
	.get(
		"/packs/:key/manifest",
		rateLimit({
			by: "ip",
			key: "content.manifest",
			// The launcher asks once per pack, signed in or not: a player who
			// installs them all takes over 20, and a home or a LAN has several.
			max: 300,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("param", keyParam),
		async (c) => {
			const { key } = c.req.valid("param");
			// ETag from a small projection: a 304 never loads the file list.
			const etag = await getManifestEtag(key);
			if (!etag) {
				throw notFound("Unknown content pack");
			}
			c.header("Cache-Control", MANIFEST_CACHE);
			if (etagMatches(c.req.header("if-none-match"), etag)) {
				c.header("ETag", etag);
				return c.body(null, 304);
			}
			const manifest = await getManifestJson(key, etag);
			if (!manifest) {
				throw notFound("Unknown content pack");
			}
			c.header("ETag", manifest.etag);
			c.header("Content-Type", "application/json; charset=UTF-8");
			return c.body(manifest.body);
		}
	)
	.post(
		"/upload-test",
		describe({
			description:
				"Titan Desktop sends 4 MB in pieces of 256 KiB, only when the player clicks Test upload, and times them. Nothing is stored.",
			response: uploadTestSchema,
			summary: "Upload speed test: counts the bytes it was sent",
		}),
		rateLimit({
			by: "ip",
			key: "content.upload-test",
			max: UPLOAD_TEST_PIECES,
			store: "memory",
			windowMs: 10 * 60_000,
		}),
		async (c) => c.json({ bytes: (await c.req.arrayBuffer()).byteLength }, 200)
	)
	.post(
		"/packs",
		describe({ status: 201 }),
		requireRole("admin"),
		bodyLimit({
			maxSize: MAX_PUBLISH_BYTES,
			onError: () => {
				throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Manifest is too large");
			},
		}),
		idempotent(),
		validate("json", publishPackInput),
		async (c) => {
			const result = await publishPack(c.req.valid("json"));
			c.get("log").set({
				content: {
					changed: result.changed,
					files: result.pack.fileCount,
					key: result.pack.key,
					version: result.pack.version,
				},
			});
			return c.json(
				{ changed: result.changed, pack: { ...result.pack, files: undefined } },
				result.changed ? 201 : 200
			);
		}
	)
	.delete(
		"/packs/:key",
		requireRole("admin"),
		idempotent(),
		validate("param", keyParam),
		async (c) => {
			if (!(await deletePack(c.req.valid("param").key))) {
				throw notFound("Unknown content pack");
			}
			return c.json({ ok: true });
		}
	);
