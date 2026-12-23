// /api/tf2-data: the TF2 item data the Outpost, the loadout builder and the
// item picker read (#1404). A GitHub job reads it out of the game after every
// TF2 update and sends it here; shapes and limits are
// @hype/contracts/tf2-items/data-api.
//
//   GET   /version          build, date and counts                anyone
//   GET   /files/:name      one file                              anyone
//   POST  /publish          all fourteen files (gzip)             the job
//   POST  /pictures/check   which pictures are not stored yet     the job
//   PUT   /pictures/<path>  store one picture                     the job
//   POST  /failed           tell staff that a run failed          the job
//
// The job proves itself with the token GitHub signs for its run
// (services/tf2/catalog/job-token.ts); no session and no cookie is read. The
// token is checked before anything of the body is.

import {
	TF2_DATA_LIMITS,
	type Tf2DataVersion,
	tf2DataFailedAnswerSchema,
	tf2DataFailedSchema,
	tf2DataPublishedSchema,
	tf2DataPublishSchema,
	tf2DataVersionSchema,
	tf2PictureCheckedSchema,
	tf2PictureCheckSchema,
	tf2PicturePathSchema,
	tf2PictureStoredSchema,
} from "@hype/contracts/tf2-items/data-api";
import { PRIVATE_TF2_DATA_FILES } from "@hype/contracts/tf2-items/data-files";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	badRequest,
	cacheFor,
	errorBody,
	HttpError,
	notFound,
	rateLimit,
	unauthorized,
	validate,
} from "../lib/http";
import { describe, documentAuth, type RouteError } from "../lib/route-meta";
import { tellFailed } from "../services/tf2/catalog/alerts";
import { isItemDataJob } from "../services/tf2/catalog/job-token";
import {
	missingPictures,
	storePicture,
} from "../services/tf2/catalog/pictures";
import { publishTf2Data, unzipCapped } from "../services/tf2/catalog/publish";
import { publishedTf2Data } from "../services/tf2/catalog/published";

const MINUTE_MS = 60_000;
const VERSION_CACHE_SECONDS = 60;
const FILE_CACHE_SECONDS = 300;
/** Of the content hash: plenty to tell two versions of a file apart. */
const ETAG_LENGTH = 32;
const ACCEPTS_GZIP = /(?:^|[\s,])gzip(?!\s*;\s*q=0(?:\.0+)?\s*(?:,|$))/i;
const PICTURE_TYPE_PARAMETERS = /;.*$/s;
const tags = ["tf2-data"];

/** By IP and before the token check, so guesses are limited too. */
export const TF2_DATA_RATE_LIMITS = {
	failed: {
		by: "ip",
		key: "tf2-data.failed",
		max: 10,
		store: "memory",
		windowMs: 10 * MINUTE_MS,
	},
	pictures: {
		by: "ip",
		key: "tf2-data.pictures",
		max: 600,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	publish: {
		by: "ip",
		key: "tf2-data.publish",
		max: 10,
		store: "memory",
		windowMs: 10 * MINUTE_MS,
	},
} as const;

const picturesLimit = rateLimit(TF2_DATA_RATE_LIMITS.pictures);

const requireJob: MiddlewareHandler<AppEnv> = async (c, next) => {
	if (!(await isItemDataJob(c.req.header("authorization")))) {
		throw unauthorized("Only the item data job may do this");
	}
	await next();
};
const jobAuth = () =>
	documentAuth({ role: "tf2-data-job", schemes: ["bearer"] });

const UNAUTHORIZED: RouteError = { code: "UNAUTHORIZED", status: 401 };
const INVALID: RouteError = { code: "VALIDATION_ERROR", status: 400 };
const TOO_LARGE: RouteError = { code: "PAYLOAD_TOO_LARGE", status: 413 };
const NOT_GZIP: RouteError = { code: "UNSUPPORTED_MEDIA_TYPE", status: 415 };
const NO_BUCKET: RouteError = { code: "MEDIA_NOT_SET_UP", status: 503 };

const picturePathParam = z.object({ path: tf2PicturePathSchema });

const noVersion: Tf2DataVersion = {
	build: null,
	counts: {},
	publishedAt: null,
};

/** True for a gzip body, false for a plain one; anything else is refused. */
function isZipped(encoding: string | undefined): boolean {
	const name = encoding?.trim().toLowerCase();
	if (!name || name === "identity") {
		return false;
	}
	if (name === "gzip") {
		return true;
	}
	throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Send gzip or plain JSON");
}

/** The job zips every JSON body: hands `validate` the plain one. */
const unzipJson: MiddlewareHandler<AppEnv> = async (c, next) => {
	if (isZipped(c.req.header("content-encoding"))) {
		const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
		let json: Buffer;
		try {
			json = await unzipCapped(bytes, TF2_DATA_LIMITS.smallJsonBytes);
		} catch (error) {
			throw error instanceof HttpError
				? error
				: badRequest("The body is not valid gzip");
		}
		const { headers, method, url } = c.req.raw;
		const plain = new Headers(headers);
		plain.delete("content-encoding");
		plain.delete("content-length");
		c.req.raw = new Request(url, {
			body: new Uint8Array(json),
			headers: plain,
			method,
		});
	}
	await next();
};

export const tf2DataRoutes = new Hono<AppEnv>()
	.get(
		"/version",
		describe({
			description:
				"The game build the item data was read from, when it was published and the entries per file. build is null before the first publish.",
			response: tf2DataVersionSchema,
			summary: "Which TF2 item data is live",
			tags,
		}),
		async (c) => {
			const version = await publishedTf2Data().current();
			cacheFor(c, VERSION_CACHE_SECONDS);
			return c.json(
				version
					? {
							build: version.build,
							counts: Object.fromEntries(
								[...version.files].map(([name, { count }]) => [name, count])
							),
							publishedAt: version.publishedAt.toISOString(),
						}
					: noVersion
			);
		}
	)
	.get(
		"/files/:name",
		describe({
			description:
				"One file of the item data as JSON, for example items-scout.json, skins.json, taunts.json, unusuals.json or effects.json. 404 for any other name, and for every name before the first publish: readers then use the copy under /assets/tf.",
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "TF2_CATALOG_UNAVAILABLE", status: 503 },
			],
			response: z.record(z.string(), z.unknown()),
			summary: "One file of the TF2 item data",
			tags,
		}),
		async (c) => {
			const name = c.req.param("name");
			const file = PRIVATE_TF2_DATA_FILES.includes(name)
				? null
				: await publishedTf2Data().file(name);
			if (!file) {
				throw notFound("There is no such item data file");
			}
			cacheFor(c, FILE_CACHE_SECONDS);
			// Answers 304 to a matching If-None-Match (the etag step in app.ts).
			// Weak: the zipped and the plain answer share it.
			c.header("ETag", `W/"${file.sha256.slice(0, ETAG_LENGTH)}"`);
			c.header("Vary", "Accept-Encoding", { append: true });
			c.header("Content-Type", "application/json; charset=UTF-8");
			if (ACCEPTS_GZIP.test(c.req.header("accept-encoding") ?? "")) {
				c.header("Content-Encoding", "gzip");
				return c.body(new Uint8Array(file.data));
			}
			return c.body(
				new Uint8Array(await unzipCapped(file.data, TF2_DATA_LIMITS.jsonBytes))
			);
		}
	)
	.post(
		"/publish",
		describe({
			description:
				"Called by the item data workflow only, with the token GitHub signs for its run. Takes all fourteen files together, as gzipped JSON, or none. A file that does not have its shape, or a list that lost more than 3 % of its entries, is refused with 422 { refused: [reason] }: the last good data stays and staff are told. The build that is live already is answered with unchanged: true. force takes that build again, or an older one, and skips no other check.",
			errors: [
				UNAUTHORIZED,
				{ code: "CONFLICT", status: 409 },
				TOO_LARGE,
				NOT_GZIP,
				{ code: "TF2_DATA_REFUSED", status: 422 },
			],
			request: tf2DataPublishSchema,
			response: tf2DataPublishedSchema,
			summary: "Publish new TF2 item data",
			tags,
		}),
		jobAuth(),
		rateLimit(TF2_DATA_RATE_LIMITS.publish),
		requireJob,
		async (c) => {
			const zipped = isZipped(c.req.header("content-encoding"));
			const bytes = new Uint8Array(await c.req.arrayBuffer());
			const result = await publishTf2Data(bytes, { zipped });
			if ("refused" in result) {
				return c.json(
					{
						...errorBody("TF2_DATA_REFUSED", "The item data was refused"),
						refused: result.refused,
					},
					422
				);
			}
			return c.json(result);
		}
	)
	.post(
		"/pictures/check",
		describe({
			description:
				"Called by the item data workflow only. Which of the pictures are not stored yet, and the address stored ones are under: base followed by the path.",
			errors: [INVALID, UNAUTHORIZED, TOO_LARGE, NOT_GZIP, NO_BUCKET],
			response: tf2PictureCheckedSchema,
			summary: "Which item pictures are missing",
			tags,
		}),
		jobAuth(),
		picturesLimit,
		requireJob,
		unzipJson,
		validate("json", tf2PictureCheckSchema),
		async (c) => c.json(await missingPictures(c.req.valid("json").paths))
	)
	.put(
		"/pictures/:path{.+}",
		describe({
			description: `Called by the item data workflow only. The body is the picture itself, a still WebP or PNG of at most ${TF2_DATA_LIMITS.pictureBytes / 1024} KB; its path has up to nine folders and ends in .webp or .png. A picture that is there already is replaced.`,
			errors: [
				INVALID,
				UNAUTHORIZED,
				TOO_LARGE,
				{ code: "NOT_A_PICTURE", status: 415 },
				NO_BUCKET,
			],
			response: tf2PictureStoredSchema,
			summary: "Store one item picture",
			tags,
		}),
		jobAuth(),
		picturesLimit,
		requireJob,
		validate("param", picturePathParam),
		async (c) => {
			const declared = c.req
				.header("content-type")
				?.replace(PICTURE_TYPE_PARAMETERS, "")
				.trim()
				.toLowerCase();
			const { url } = await storePicture(
				c.req.valid("param").path,
				declared,
				new Uint8Array(await c.req.arrayBuffer())
			);
			return c.json({ ok: true as const, url });
		}
	)
	.post(
		"/failed",
		describe({
			description:
				"Called by the item data workflow only, when a step of it failed: staff are told, once in twelve hours for the same step.",
			errors: [INVALID, UNAUTHORIZED, TOO_LARGE, NOT_GZIP],
			response: tf2DataFailedAnswerSchema,
			summary: "Report a failed run of the item data job",
			tags,
		}),
		jobAuth(),
		rateLimit(TF2_DATA_RATE_LIMITS.failed),
		requireJob,
		unzipJson,
		validate("json", tf2DataFailedSchema),
		async (c) => {
			await tellFailed(c.req.valid("json"));
			return c.json({ ok: true as const });
		}
	);
