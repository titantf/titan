// Reads a compile request: the layout as JSON alone, or multipart with the
// layout as a text field and one file per uploaded font. Every size is capped
// here (TF2_HUD_LIMITS) before anything is parsed; nothing in the request
// names a path on the server: a font field is named by a layout font id, and
// a file whose own name is a path is refused.

import { DomainError } from "@hype/contracts/errors";
import {
	TF2_HUD_ERROR_CODES,
	TF2_HUD_FONT_FIELD,
	TF2_HUD_LAYOUT_FIELD,
	TF2_HUD_LIMITS,
} from "@hype/contracts/tf2-hud";
import { isBareFileName, layoutIdSchema } from "@hype/tf-hud";

import { HttpError } from "../../../lib/errors";

export interface CompileRequest {
	/** Uploaded font bytes by the layout's font id. */
	fonts: Map<string, Uint8Array>;
	/** The parsed JSON, not yet checked against the layout schema. */
	layout: unknown;
}

/**
 * The form a request parses to, typed by what `Request.formData()` returns.
 * The global `FormData` of the Bun types declares `entries()` as string pairs
 * only, which a file field is not.
 */
type RequestForm = Awaited<ReturnType<Request["formData"]>>;

/** One file of the form, as the form types it. */
type FormFile = Exclude<ReturnType<RequestForm["get"]>, string | null>;

const encoder = new TextEncoder();

function invalid(
	message: string,
	status: 400 | 413 | 415 = 400,
	cause?: unknown
): DomainError {
	return new DomainError(
		status,
		TF2_HUD_ERROR_CODES.requestInvalid,
		message,
		undefined,
		{ cause }
	);
}

function tooLarge(what: string, limit: number): DomainError {
	return invalid(`${what} is over ${Math.round(limit / 1024)} KB`, 413);
}

function parseLayoutText(text: string): unknown {
	// Characters first (cheap, and never fewer than the bytes), then bytes.
	if (
		text.length > TF2_HUD_LIMITS.layoutBytes ||
		encoder.encode(text).length > TF2_HUD_LIMITS.layoutBytes
	) {
		throw tooLarge("The layout", TF2_HUD_LIMITS.layoutBytes);
	}
	try {
		return JSON.parse(text);
	} catch (error) {
		throw invalid("The layout is not valid JSON", 400, error);
	}
}

async function readForm(request: Request): Promise<RequestForm> {
	try {
		return await request.formData();
	} catch (error) {
		throw invalid("The form could not be read", 400, error);
	}
}

async function parseMultipart(request: Request): Promise<CompileRequest> {
	const form = await readForm(request);
	const layoutFields = form.getAll(TF2_HUD_LAYOUT_FIELD);
	const [layoutField] = layoutFields;
	if (layoutFields.length !== 1 || typeof layoutField !== "string") {
		throw invalid(
			`Send the layout as a text field named "${TF2_HUD_LAYOUT_FIELD}"`
		);
	}
	const layout = parseLayoutText(layoutField);
	const files: [id: string, file: FormFile][] = [];
	for (const [name, value] of form.entries()) {
		if (name === TF2_HUD_LAYOUT_FIELD) {
			continue;
		}
		if (!name.startsWith(TF2_HUD_FONT_FIELD) || typeof value === "string") {
			throw invalid("The form has a field the compiler does not read");
		}
		if (files.length >= TF2_HUD_LIMITS.fonts) {
			throw invalid(`At most ${TF2_HUD_LIMITS.fonts} font files`);
		}
		if (value.size > TF2_HUD_LIMITS.fontBytes) {
			throw tooLarge("A font file", TF2_HUD_LIMITS.fontBytes);
		}
		const id = name.slice(TF2_HUD_FONT_FIELD.length);
		if (!layoutIdSchema.safeParse(id).success) {
			throw invalid("A font field is named by its font id in the layout");
		}
		if (value.name !== "" && !isBareFileName(value.name)) {
			throw invalid("A font file is sent by its name, not by a path");
		}
		files.push([id, value]);
	}
	if (new Set(files.map(([id]) => id)).size !== files.length) {
		throw invalid("Each font may be sent once");
	}
	const fonts = new Map(
		await Promise.all(
			files.map(
				async ([id, file]) =>
					[id, new Uint8Array(await file.arrayBuffer())] as const
			)
		)
	);
	return { fonts, layout };
}

async function parseRequest(request: Request): Promise<CompileRequest> {
	const type = (request.headers.get("content-type") ?? "").toLowerCase();
	if (type.startsWith("multipart/form-data")) {
		return await parseMultipart(request);
	}
	if (type.startsWith("application/json")) {
		return { fonts: new Map(), layout: parseLayoutText(await request.text()) };
	}
	throw invalid("Send application/json or multipart/form-data", 415);
}

/**
 * The layout and fonts of a compile request, or a 400, 413 or 415. A request
 * that has not arrived whole after `readMs` is given up on with a 408.
 */
export async function readCompileRequest(
	request: Request,
	readMs: number = TF2_HUD_LIMITS.readMs
): Promise<CompileRequest> {
	const reading = parseRequest(request);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			reject(
				new HttpError(
					408,
					TF2_HUD_ERROR_CODES.requestTimeout,
					"The request took too long to arrive"
				)
			);
		}, readMs);
	});
	try {
		return await Promise.race([reading, late]);
	} finally {
		clearTimeout(timer);
		// A read still running after the deadline ends with its connection.
		reading.catch(() => undefined);
	}
}
