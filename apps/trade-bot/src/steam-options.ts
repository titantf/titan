// steam-user constructor options (shared by the bot and the one-off login).
//
// `protocol: WebSocket` is load-bearing: steam-user's default (`Auto`) also
// picks netfilter (TCP) CMs, whose channel encryption goes through
// @doctormckay/steam-crypto's synchronous `cipher.end(); cipher.read()`. On
// Bun (1.4.2) that read is one AES block short, so the HMAC check fails and an
// async ERR_OSSL_BAD_DECRYPT crashes the process (test/runtime-deps.test.ts
// keeps a canary for it). WebSocket CMs use TLS instead of that cipher.
import SteamUser from "steam-user";

type SteamUserOptions = NonNullable<ConstructorParameters<typeof SteamUser>[0]>;

/** The long-running bot: reconnects itself and renews its refresh token. */
export const STEAM_USER_OPTIONS = {
	autoRelogin: true,
	dataDirectory: null, // no sentry/machine files; refresh token handled by TokenStore
	protocol: SteamUser.EConnectionProtocol.WebSocket,
	renewRefreshTokens: true,
} satisfies SteamUserOptions;

/** `bun run login`: a single interactive logon that stores the refresh token. */
export const LOGIN_STEAM_USER_OPTIONS = {
	autoRelogin: false,
	dataDirectory: null,
	protocol: SteamUser.EConnectionProtocol.WebSocket,
	renewRefreshTokens: false,
} satisfies SteamUserOptions;
