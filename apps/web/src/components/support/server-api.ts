import { ApiError, apiGet, isMalformedRef } from "@/lib/api";
import { needsFullSignIn } from "@/lib/full-sign-in";

export type Loaded<T> =
	| { ok: true; data: T }
	| { ok: false; status: 401 | 403 | 404; fullSignIn?: true };

/**
 * apiGet that turns 401/403/404 into a value (for sign-in / not-found states);
 * a malformed id (400 `VALIDATION_ERROR`) reads as 404. `fullSignIn`: in game
 * this needs the normal Steam sign-in (#1561); `SignInRequired` offers it.
 */
export async function load<T>(
	path: string,
	query?: Record<string, string | number | boolean | null | undefined>
): Promise<Loaded<T>> {
	try {
		return { data: await apiGet<T>(path, query), ok: true };
	} catch (error) {
		if (needsFullSignIn(error)) {
			return { fullSignIn: true, ok: false, status: 403 };
		}
		if (error instanceof ApiError && isMalformedRef(error)) {
			return { ok: false, status: 404 };
		}
		if (
			error instanceof ApiError &&
			(error.status === 401 || error.status === 403 || error.status === 404)
		) {
			return { ok: false, status: error.status };
		}
		throw error;
	}
}
