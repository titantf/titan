// Social limits without zod, for client bundles (`@hype/contracts/social`
// re-exports them next to its schemas).

export const POST_MAX_LENGTH = 5000;
export const COMMENT_MAX_LENGTH = 2000;

/** The most SteamID64s one `GET /api/social/levels` takes. */
export const LEVEL_TAGS_MAX = 100;

/** The most posts and comments one `GET /api/social/counts` takes. */
export const POST_COUNTS_MAX = 50;

/** The most SteamID64s one `GET /api/social/players` takes. */
export const PLAYER_CARDS_MAX = 100;
