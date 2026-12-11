/**
 * The `openid.*` fields of a Steam callback, read ONCE, so that the local
 * checks and the body sent to Steam for `check_authentication` can never see
 * different values.
 *
 * Why this exists: `URLSearchParams.get` returns the FIRST value of a repeated
 * key, while a form body built with `set` in a loop keeps the LAST. A callback
 * that carries `openid.claimed_id` twice could therefore pass the local checks
 * as one SteamID while Steam verifies the genuine assertion of another. The
 * same split can come from keys that only look alike to one of the two parsers
 * (`OpenID.claimed_id`, `openid_claimed_id`, `openid.claimed.id`), so a key
 * that is not one of the exact protocol fields is refused as well, and nothing
 * outside this list is ever forwarded to Steam.
 *
 * Keys are compared after URL decoding (`URLSearchParams` decodes them), so
 * `openid%2Eclaimed_id` counts as `openid.claimed_id`.
 */

/** Read-only view of the accepted fields; the single source for every check. */
export type OpenIdFields = ReadonlyMap<string, string>;

export type OpenIdFieldsRefusal = "repeated" | "unknown";

export type OpenIdFieldsResult =
	| { fields: OpenIdFields; ok: true }
	| { ok: false; reason: OpenIdFieldsRefusal };

/**
 * Every field of an OpenID 2.0 positive assertion (section 10.1) as Steam
 * sends it. Steam uses no extensions, so there are no `openid.ns.*` keys.
 */
export const OPENID_FIELD_NAMES: ReadonlySet<string> = new Set([
	"openid.assoc_handle",
	"openid.claimed_id",
	"openid.identity",
	"openid.invalidate_handle",
	"openid.mode",
	"openid.ns",
	"openid.op_endpoint",
	"openid.response_nonce",
	"openid.return_to",
	"openid.sig",
	"openid.signed",
]);

/** Any key that mentions OpenID, in any case or spelling, is held to the list. */
const OPENID_LIKE_RE = /openid/iu;

/**
 * Collects the `openid.*` fields of the callback query. Refuses the whole
 * callback when a field occurs more than once ("repeated") or when a key that
 * mentions OpenID is not one of the exact protocol fields ("unknown").
 */
export function readOpenIdFields(params: URLSearchParams): OpenIdFieldsResult {
	const fields = new Map<string, string>();
	for (const [key, value] of params) {
		if (!OPENID_LIKE_RE.test(key)) {
			continue;
		}
		if (!OPENID_FIELD_NAMES.has(key)) {
			return { ok: false, reason: "unknown" };
		}
		if (fields.has(key)) {
			return { ok: false, reason: "repeated" };
		}
		fields.set(key, value);
	}
	return { fields, ok: true };
}

/**
 * The exact form body for Steam's `check_authentication`: the accepted fields
 * and nothing else, with only `openid.mode` replaced as the protocol requires.
 */
export function checkAuthenticationBody(fields: OpenIdFields): URLSearchParams {
	const body = new URLSearchParams();
	for (const [key, value] of fields) {
		body.append(key, value);
	}
	body.set("openid.mode", "check_authentication");
	return body;
}
