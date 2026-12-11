// How long the server logs are kept before their TTL index purges them.

/** Raw heartbeat rows are kept this long (the browser only needs the last 180 s). */
export const HEARTBEAT_RETENTION_SECONDS = 7 * 86_400;

/** Seed requests and RCON commands are kept 30 days (staff logs), then purged by TTL. */
export const EPHEMERAL_RETENTION_SECONDS = 30 * 86_400;
