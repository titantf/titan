/**
 * TF2 HUD builder API (`/api/hud/*`), shared by the server and the /hud page.
 * Public, no sign-in: anyone can build a HUD.
 *
 *   GET  /defaults  where TF2 puts every panel of the catalogue by default
 *   POST /compile   a layout as JSON, or multipart with a "layout" text field
 *                   and one "font:<id>" file per uploaded font; answers the
 *                   compiled HUD as a zip for tf/custom
 *
 * The layout schema and the defaults' shape belong to the engine
 * (`@hype/tf-hud`); this module holds only the wire rules both ends share.
 * Import-free, so the page can read the limits without pulling in a schema.
 */

export const TF2_HUD_DEFAULTS_PATH = "/api/hud/defaults";
export const TF2_HUD_COMPILE_PATH = "/api/hud/compile";

export const TF2_HUD_LIMITS = {
	/**
	 * Whole compile request: the layout plus every font file. Under the
	 * server's 2 MiB backstop for any request, so a request over this limit
	 * still gets the API's own 413.
	 */
	bodyBytes: 1920 * 1024,
	/** The compiler's time on one request; checked between its steps. */
	compileMs: 2000,
	/** Compiles one account (signed out: one address) may ask for in a minute. */
	compilesPerMinute: 10,
	/** Reads of the defaults one account (signed out: one address) may make in a minute. */
	defaultsPerMinute: 120,
	/** One uploaded font file. */
	fontBytes: 1024 * 1024,
	/** Uploaded font files in one request. */
	fonts: 4,
	/** Validation issues sent back at most. */
	issues: 50,
	/** The layout as JSON text. */
	layoutBytes: 256 * 1024,
	/** The time the server waits for the whole request to arrive. */
	readMs: 15_000,
	/** The compiled zip; a HUD over this is refused, not sent. */
	zipBytes: 3 * 1024 * 1024,
} as const;

/** The multipart field of an uploaded font is this prefix and the layout's font id. */
export const TF2_HUD_FONT_FIELD = "font:";

/** The multipart field of the layout (JSON text). */
export const TF2_HUD_LAYOUT_FIELD = "layout";

/** Seconds a browser or the site may reuse the defaults: they change only with a TF2 update on the server. */
export const TF2_HUD_DEFAULTS_CACHE_SECONDS = 300;

/** The download's content type; its file name is "<folder>.zip", built by the server. */
export const TF2_HUD_ZIP_TYPE = "application/zip";

export const TF2_HUD_ERROR_CODES = {
	/** The server has no extracted TF2 HUD base to read defaults from or build on. */
	baseMissing: "HUD_BASE_MISSING",
	/** The engine refused the layout while compiling (a font the layout lists was not sent). */
	compileFailed: "HUD_COMPILE_FAILED",
	/** The compiler ran out of its time on this request. */
	compileTimeout: "HUD_COMPILE_TIMEOUT",
	/** An uploaded file is not a TrueType or OpenType font the game can load. */
	fontInvalid: "HUD_FONT_INVALID",
	/** The layout failed the engine's schema; `details.issues` lists where. */
	layoutInvalid: "HUD_LAYOUT_INVALID",
	/** The compiled HUD is larger than a download may be. */
	outputTooLarge: "HUD_OUTPUT_TOO_LARGE",
	/** The request is not a layout the compiler can read (fields, JSON, sizes). */
	requestInvalid: "HUD_REQUEST_INVALID",
	/** The request did not arrive in time. */
	requestTimeout: "HUD_REQUEST_TIMEOUT",
} as const;

/** One schema problem of a refused layout, as `details.issues` lists it. */
export interface Tf2HudIssue {
	message: string;
	path: string;
}

/** The body of GET /api/hud/defaults; `Defaults` is the engine's HudDefaults. */
export interface Tf2HudDefaultsBody<Defaults> {
	defaults: Defaults;
	/** TF2's PatchVersion the defaults were read from. */
	patchVersion: string;
	/** The layout schema version the server compiles. */
	schemaVersion: number;
}
