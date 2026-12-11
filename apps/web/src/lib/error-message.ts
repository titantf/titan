import { ApiError } from "@/lib/api-client";

/** Human message from an API error (first zod field error when present). */
export function errorMessage(
	error: unknown,
	fallback = "Something went wrong"
): string {
	if (error instanceof ApiError) {
		const details = error.details as
			| {
					fieldErrors?: Record<string, string[] | undefined>;
					formErrors?: string[];
			  }
			| undefined;
		const field = details?.fieldErrors
			? Object.values(details.fieldErrors).flat().find(Boolean)
			: undefined;
		return field ?? details?.formErrors?.[0] ?? error.message;
	}
	return error instanceof Error ? error.message : fallback;
}
