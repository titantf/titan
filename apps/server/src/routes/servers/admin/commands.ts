// In-game chat command reference (legacy addcommands.php): the staff side of
// the public GET /api/servers/commands list. Admins and up write; a command
// name exists once, whatever its case.

import {
	pastedLines,
	splitCommandLine,
} from "@hype/contracts/staff-maps-commands";
import { ServerCommandModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../../lib/http";
import {
	badRequest,
	HttpError,
	notFound,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { toStaffCommandDto } from "../../../services/servers/dto";
import { commandSchema, idParam } from "./shared";
import {
	bulkAddResponse,
	IGNORE_CASE,
	logChanges,
	logNames,
	okResponse,
} from "./staff-content";

const commandResponse = z.object({
	alias: z.string(),
	category: z.string(),
	command: z.string(),
	description: z.string(),
	id: z.string(),
});

const COMMAND_EXISTS = {
	code: "COMMAND_EXISTS",
	description: "Another command has this name (case is ignored)",
	status: 409,
};

/** 409 when another command already has this name. */
async function assertCommandFree(command: string, exceptId?: string) {
	const taken = await ServerCommandModel.exists({
		command,
		...(exceptId ? { _id: { $ne: exceptId } } : {}),
	}).collation(IGNORE_CASE);
	if (taken) {
		throw new HttpError(
			409,
			COMMAND_EXISTS.code,
			`The command ${command} is already in the list`
		);
	}
}

const COMMAND_LOG_LABELS = {
	alias: "alias",
	category: "category",
	command: "command",
	description: "description",
};

export const commandRoutes = new Hono<AppEnv>()
	/**
	 * POST /commands/bulk { text }: one command per line,
	 * "command|alias|description|category" (legacy addcommands.php). Names
	 * already in the list, or repeated in the paste, are skipped.
	 */
	.post(
		"/commands/bulk",
		describe({
			response: bulkAddResponse,
			status: 201,
			summary: "Add many chat commands from a paste; duplicates are skipped",
		}),
		requireRole("admin"),
		idempotent(),
		validate("json", z.object({ text: z.string().min(1).max(100_000) })),
		async (c) => {
			const rows = pastedLines(c.req.valid("json").text).map((line) =>
				commandSchema.safeParse(splitCommandLine(line))
			);
			const invalid = rows.findIndex((r) => !r.success);
			if (invalid !== -1) {
				throw badRequest(`Line ${invalid + 1} is invalid`);
			}
			const seen = new Set<string>();
			const unique = rows
				.map((r) => (r.success ? r.data : null))
				.filter((r) => r !== null)
				.filter((r) => {
					const key = r.command.toLowerCase();
					if (seen.has(key)) {
						return false;
					}
					seen.add(key);
					return true;
				});
			const existing = await ServerCommandModel.find({
				command: { $in: unique.map((r) => r.command) },
			})
				.collation(IGNORE_CASE)
				.select("command")
				.lean();
			const have = new Set(existing.map((e) => e.command.toLowerCase()));
			const fresh = unique.filter((r) => !have.has(r.command.toLowerCase()));
			if (fresh.length > 0) {
				await ServerCommandModel.insertMany(fresh);
			}
			const skipped = rows.length - fresh.length;
			await logStaffAction(
				staffActorOf(c),
				fresh.length > 0
					? `added ${fresh.length} chat command(s) from a paste (${logNames(fresh.map((r) => r.command))})${skipped > 0 ? `; skipped ${skipped} already in the list` : ""}`
					: `pasted ${rows.length} chat command(s); all were already in the list, none added`
			);
			return c.json({ inserted: fresh.length, skipped }, 201);
		}
	)
	.post(
		"/commands",
		describe({
			errors: [COMMAND_EXISTS],
			response: commandResponse,
			status: 201,
			summary: "Add one chat command",
		}),
		requireRole("admin"),
		idempotent(),
		validate("json", commandSchema),
		async (c) => {
			const body = c.req.valid("json");
			await assertCommandFree(body.command);
			const doc = await ServerCommandModel.create(body);
			await logStaffAction(
				staffActorOf(c),
				`added chat command ${doc.command} (category ${doc.category}${doc.alias ? `, alias ${doc.alias}` : ""}, ${String(doc._id)})`
			);
			return c.json(toStaffCommandDto(doc), 201);
		}
	)
	.patch(
		"/commands/:id",
		describe({
			errors: [COMMAND_EXISTS],
			response: commandResponse,
			summary: "Edit a chat command",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", commandSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const body = c.req.valid("json");
			const before = await ServerCommandModel.findById(id).lean();
			if (!before) {
				throw notFound("Command not found");
			}
			await assertCommandFree(body.command, id);
			const doc = await ServerCommandModel.findByIdAndUpdate(
				id,
				{ $set: body },
				{ returnDocument: "after", runValidators: true }
			).lean();
			if (!doc) {
				throw notFound("Command not found");
			}
			const was = toStaffCommandDto(before);
			const now = toStaffCommandDto(doc);
			const changes = logChanges(COMMAND_LOG_LABELS, was, now);
			if (changes) {
				await logStaffAction(
					staffActorOf(c),
					`edited chat command ${was.command} (${id}): ${changes}`
				);
			}
			return c.json(now);
		}
	)
	.delete(
		"/commands/:id",
		describe({ response: okResponse, summary: "Delete a chat command" }),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			const doc = await ServerCommandModel.findByIdAndDelete(id).lean();
			if (!doc) {
				throw notFound("Command not found");
			}
			await logStaffAction(
				staffActorOf(c),
				`deleted chat command ${doc.command} (category ${doc.category ?? "Miscellaneous"}, ${id})`
			);
			return c.json({ ok: true as const });
		}
	);
