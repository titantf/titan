import { ApiError, api } from "./api-client";

/** The API itself says that there is no such thing, not a proxy. */
export const isGone = (error: unknown) =>
	error instanceof ApiError &&
	error.status === 404 &&
	!error.code.startsWith("HTTP_");

/**
 * Deletes something that may be gone already: deleted on another device, or
 * removed by a moderator. The player wanted it gone, so that is no error and
 * the page takes it off (#5316).
 */
export async function deleteOrGone(path: string): Promise<void> {
	try {
		await api.delete(path);
	} catch (error) {
		if (!isGone(error)) {
			throw error;
		}
	}
}
