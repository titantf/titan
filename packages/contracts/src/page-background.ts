/**
 * The player's page background saved to the account (`/api/page-background`),
 * shared by the server and the site's backdrop. Signed in only; every route
 * acts on the caller's own account and takes no id, name or path.
 *
 *   GET     the caller's picture as WebP; 204 when the account has none
 *   PUT     multipart with one file field "picture"; replaces the picture.
 *           The server reads the type from the bytes (PNG, JPEG or still
 *           WebP), re-encodes to WebP without metadata and answers its size
 *   DELETE  clears it; `removed` says whether there was one
 *
 * Import-free, so the page can read the limits without pulling in a schema.
 */

export const PAGE_BACKGROUND_PATH = "/api/page-background";

/** The multipart field of the picture. */
export const PAGE_BACKGROUND_FIELD = "picture";

/** What the server stores and serves, whatever was sent. */
export const PAGE_BACKGROUND_TYPE = "image/webp";

export const PAGE_BACKGROUND_LIMITS = {
	/**
	 * The whole upload request: the picture and its multipart frame. Under the
	 * server's 2 MiB backstop for any request, so a request over this limit
	 * still gets the API's own 413.
	 */
	bodyBytes: 1600 * 1024,
	/** Clears one account may ask for in an hour. */
	deletesPerHour: 30,
	/** The longer side of a picture the server will decode. */
	inputEdge: 8192,
	/** Width times height of a picture the server will decode (a 4K screen). */
	inputPixels: 3840 * 2160,
	/** The longer side of the stored picture; a larger one is scaled down. */
	outputEdge: 2560,
	/** Reads of the picture one account may make in a minute. */
	readsPerMinute: 120,
	/** The stored WebP; a picture that cannot be made this small is refused. */
	storedBytes: 1536 * 1024,
	/** The picture file as sent. */
	uploadBytes: 1536 * 1024,
	/** Uploads one account may make in an hour. */
	uploadsPerHour: 20,
} as const;

export const PAGE_BACKGROUND_ERROR_CODES = {
	/** The picture moves (animated WebP or PNG); only a still is kept. */
	animated: "BACKGROUND_ANIMATED",
	/** Wider, taller or more pixels than the server decodes. */
	dimensions: "BACKGROUND_DIMENSIONS",
	/** The bytes are not a PNG, JPEG or WebP picture. */
	notAPicture: "BACKGROUND_NOT_A_PICTURE",
	/** The file, or the WebP made from it, is over its size limit. */
	tooLarge: "BACKGROUND_TOO_LARGE",
	/** The picture is damaged and could not be decoded. */
	unreadable: "BACKGROUND_UNREADABLE",
} as const;

/** The body of a PUT: the picture as stored. */
export interface PageBackgroundSaved {
	/** Size of the stored WebP. */
	bytes: number;
	height: number;
	width: number;
}

/** The body of a DELETE. */
export interface PageBackgroundRemoved {
	/** False when the account had no picture. */
	removed: boolean;
}
