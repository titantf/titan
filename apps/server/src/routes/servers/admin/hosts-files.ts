// The files of a game server's machine (titantf/titan#666, ./hosts): list,
// open, save, make a folder, move, delete, upload and download. Admins only;
// every change, opened file and download writes a staff log row. Files that
// hold keys or passwords are never listed, opened, changed or sent.
import {
	HOST_EDIT_MAX_BYTES,
	HOST_PATH_MAX,
	HOST_UPLOAD_MAX_BYTES,
	HOST_FEATURE_ROLES as ROLE,
} from "@hype/contracts/staff-server-hosts";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	badRequest,
	rateLimit,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import {
	deletePaths,
	downloadFile,
	FILE_CHANGED,
	FILE_EXISTS,
	FILE_TOO_BIG,
	listFiles,
	makeFolder,
	readFile,
	renamePath,
	uploadFiles,
	writeFile,
} from "../../../services/servers/hosts/files";
import {
	changeResponse,
	logAs,
	PANEL_ERRORS,
	requireHostScope,
	WRITE_ERRORS,
} from "./hosts";
import { idParam } from "./shared";
import { okResponse } from "./staff-content";

const HIDDEN_PATH = {
	code: "HIDDEN_PATH",
	description: "The file holds keys or passwords",
	status: 403,
};
const path = z.string().max(HOST_PATH_MAX);
const pathQuery = z.object({ path: path.default("") });
const FILE_NAME_RE = /[^\w.-]+/g;
/** An upload waits for the whole request and for the machine. */
const UPLOAD_LEASE_MS = 3 * 60_000;

const entryResponse = z.object({
	editable: z.boolean(),
	modifiedAt: z.string().nullable(),
	name: z.string(),
	path: z.string(),
	size: z.number(),
	type: z.enum(["directory", "file", "symlink"]),
});

export const hostFileRoutes = new Hono<AppEnv>()
	.get(
		"/hosts/:id/files",
		describe({
			errors: [...PANEL_ERRORS, HIDDEN_PATH],
			response: z.object({
				entries: z.array(entryResponse),
				hidden: z.number().int(),
				path: z.string(),
			}),
			summary: "The files in a folder of a server (`path` from its data root)",
		}),
		requireRole(ROLE.files),
		requireHostScope,
		validate("param", idParam),
		validate("query", pathQuery),
		async (c) =>
			c.json(
				await listFiles(c.req.valid("param").id, c.req.valid("query").path)
			)
	)
	.get(
		"/hosts/:id/files/content",
		describe({
			errors: [...PANEL_ERRORS, HIDDEN_PATH, FILE_TOO_BIG],
			response: z.object({
				content: z.string(),
				path: z.string(),
				size: z.number(),
				version: z.string(),
			}),
			summary: "Open a text file of a server",
		}),
		requireRole(ROLE.files),
		requireHostScope,
		validate("param", idParam),
		validate("query", z.object({ path })),
		async (c) =>
			c.json(
				await readFile(
					c.req.valid("param").id,
					c.req.valid("query").path,
					logAs(c)
				)
			)
	)
	.put(
		"/hosts/:id/files/content",
		describe({
			errors: [...WRITE_ERRORS, HIDDEN_PATH, FILE_TOO_BIG, FILE_CHANGED],
			response: z.object({ ok: z.literal(true), version: z.string() }),
			summary:
				"Save a text file of a server. Send the `version` it was opened with to be refused when it changed since.",
		}),
		requireRole(ROLE.fileWrite),
		requireHostScope,
		rateLimit({ key: "servers.hosts-files", max: 60, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				content: z.string().max(HOST_EDIT_MAX_BYTES),
				path,
				version: z.string().max(64).optional(),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const version = await writeFile(id, c.req.valid("json"), logAs(c));
			return c.json({ ok: true as const, version });
		}
	)
	.post(
		"/hosts/:id/files/folder",
		describe({
			errors: [...WRITE_ERRORS, HIDDEN_PATH],
			response: okResponse,
			summary: "Make a folder on a server",
		}),
		requireRole(ROLE.fileWrite),
		requireHostScope,
		rateLimit({ key: "servers.hosts-files", max: 60, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ path })),
		async (c) => {
			await makeFolder(
				c.req.valid("param").id,
				c.req.valid("json").path,
				logAs(c)
			);
			return c.json({ ok: true as const });
		}
	)
	.post(
		"/hosts/:id/files/move",
		describe({
			errors: [...WRITE_ERRORS, HIDDEN_PATH, FILE_EXISTS],
			response: okResponse,
			summary:
				"Rename or move a file or folder on a server. Refused when the new name is taken.",
		}),
		requireRole(ROLE.fileWrite),
		requireHostScope,
		rateLimit({ key: "servers.hosts-files", max: 60, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ from: path, to: path })),
		async (c) => {
			await renamePath(c.req.valid("param").id, c.req.valid("json"), logAs(c));
			return c.json({ ok: true as const });
		}
	)
	.post(
		"/hosts/:id/files/delete",
		describe({
			errors: [...WRITE_ERRORS, HIDDEN_PATH],
			response: changeResponse,
			summary: "Delete files or folders on a server",
		}),
		requireRole(ROLE.fileWrite),
		requireHostScope,
		rateLimit({ key: "servers.hosts-files", max: 60, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ paths: z.array(path).min(1).max(50) })),
		async (c) => {
			const { id } = c.req.valid("param");
			return c.json(await deletePaths(id, c.req.valid("json").paths, logAs(c)));
		}
	)
	.post(
		"/hosts/:id/files/upload",
		describe({
			errors: [...WRITE_ERRORS, HIDDEN_PATH, FILE_TOO_BIG, FILE_EXISTS],
			request: z.object({
				files: z
					.string()
					.describe(
						`One or more files (form field "files"), up to ${HOST_UPLOAD_MAX_BYTES / 1024 / 1024} MB together`
					),
			}),
			response: changeResponse.extend({ uploaded: z.array(z.string()) }),
			status: 201,
			summary:
				"Upload files to a folder of a server. Names that are already there need `replace=1`.",
		}),
		requireRole(ROLE.fileWrite),
		requireHostScope,
		rateLimit({ key: "servers.hosts-files", max: 60, windowMs: 60_000 }),
		idempotent({ leaseMs: UPLOAD_LEASE_MS }),
		validate("param", idParam),
		validate("query", pathQuery.extend({ replace: z.literal("1").optional() })),
		async (c) => {
			const body = await c.req.parseBody({ all: true });
			const raw = body.files;
			const files = (Array.isArray(raw) ? raw : [raw]).filter(
				(file): file is File => file instanceof File
			);
			if (files.length === 0) {
				throw badRequest('Send the files as the form field "files".');
			}
			const { path: dir, replace } = c.req.valid("query");
			const done = await uploadFiles(
				c.req.valid("param").id,
				{ dir, files, replace: replace === "1" },
				logAs(c)
			);
			return c.json(done, 201);
		}
	)
	.get(
		"/hosts/:id/files/download",
		describe({
			contentType: "application/octet-stream",
			description: "Sent as a file download (Content-Disposition: attachment).",
			errors: [...PANEL_ERRORS, HIDDEN_PATH],
			summary: "Download a file of a server",
		}),
		requireRole(ROLE.files),
		requireHostScope,
		rateLimit({ key: "servers.hosts-download", max: 30, windowMs: 60_000 }),
		validate("param", idParam),
		validate("query", z.object({ path })),
		async (c) => {
			const { body, name, size } = await downloadFile(
				c.req.valid("param").id,
				c.req.valid("query").path,
				logAs(c),
				c.req.raw.signal
			);
			const safe = name.replace(FILE_NAME_RE, "_") || "file";
			const headers: Record<string, string> = {
				"Cache-Control": "no-store",
				"Content-Disposition": `attachment; filename="${safe}"`,
				"Content-Type": "application/octet-stream",
				"X-Content-Type-Options": "nosniff",
			};
			if (size) {
				headers["Content-Length"] = size;
			}
			return new Response(body, { headers, status: 200 });
		}
	);
