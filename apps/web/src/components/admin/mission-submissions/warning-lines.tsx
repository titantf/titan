import { CheckIcon } from "@/components/mvm/check-notes";

/** What would go wrong with a mission on a server, one line each. */
export function WarningLines({ lines }: { lines: readonly string[] }) {
	if (lines.length === 0) {
		return null;
	}
	return (
		<ul className="grid max-h-40 gap-1.5 overflow-y-auto text-sm">
			{lines.map((line) => (
				<li className="flex items-start gap-2" key={line}>
					<CheckIcon className="mt-0.5" level="warning" />
					<span className="wrap-anywhere min-w-0">{line}</span>
				</li>
			))}
		</ul>
	);
}
