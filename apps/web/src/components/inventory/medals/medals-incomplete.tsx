import { Button } from "@hype/ui/components/button";

/** Part of the medals could not be read: "not earned" may be wrong here. */
export function MedalsIncomplete({ onRetry }: { onRetry: () => void }) {
	return (
		<div
			className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-4"
			role="alert"
		>
			<p className="text-sm">
				Some of your medals couldn't be loaded. Medals you earned may show as
				not earned here. You have not lost them.
			</p>
			<Button onClick={onRetry} size="sm" variant="outline">
				Try again
			</Button>
		</div>
	);
}
