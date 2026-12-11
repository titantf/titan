// The bot environment the infra suites start from: the four secrets, a full
// password-login environment and a token-only one (infra-config.test.ts,
// infra.test.ts).
export const SECRETS = {
	BOT_API_TOKEN: "tok_0123456789abcdef0123456789abcdef",
	BOT_HMAC_SECRET: "hmac_0123456789abcdef0123456789abcdef",
	STEAM_PASSWORD: "hunter2-very-secret",
	STEAM_SHARED_SECRET: "c2hhcmVkc2VjcmV0MTIzNDU2Nzg=",
};
export const ENV = {
	...SECRETS,
	BACKEND_URL: "https://hype.example.com",
	BOT_STEAM_ID: "76561198000000001",
	STEAM_ACCOUNT_NAME: "hypebot",
};
export const TOKEN_ONLY = {
	BACKEND_URL: ENV.BACKEND_URL,
	BOT_API_TOKEN: SECRETS.BOT_API_TOKEN,
	BOT_HMAC_SECRET: SECRETS.BOT_HMAC_SECRET,
	BOT_STEAM_ID: ENV.BOT_STEAM_ID,
	STEAM_ACCOUNT_NAME: "hypebot",
};
