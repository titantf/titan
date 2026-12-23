import type { MissionCheck } from "@hype/contracts/mission-submissions";

import { CheckIcon } from "./check-notes";

/** What the server's checks found in a mission, one line each. */
export function ReviewChecks({ checks }: { checks: readonly MissionCheck[] }) {
	const lines = [
		...new Map(checks.map((c) => [`${c.level}:${c.message}`, c])).entries(),
	];
	return (
		<ul className="grid max-h-64 gap-1.5 overflow-y-auto text-sm">
			{lines.map(([key, check]) => (
				<li className="flex items-start gap-2" key={key}>
					<CheckIcon className="mt-0.5" level={check.level} />
					<span className="wrap-anywhere min-w-0">{check.message}</span>
				</li>
			))}
		</ul>
	);
}
