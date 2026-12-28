import { errorMessage } from "@/components/support/use-submit";

/**
 * Why a form was not sent, next to its button for as long as it holds: the
 * toast that says it too goes away. Shows nothing without an `error`.
 */
export function SendError({
	error,
	say = errorMessage,
}: {
	error: unknown;
	say?: (error: unknown) => string;
}) {
	return error ? (
		<p className="text-destructive text-sm">{say(error)}</p>
	) : null;
}
