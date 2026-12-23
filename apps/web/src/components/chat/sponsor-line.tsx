import type { SponsorLine } from "@hype/contracts/sponsor-lines";
import { Button } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";

/**
 * The labelled ad line above the message box of the chat page
 * (titantf/titan#99). Without a sponsor it is not there at all.
 */
export function SponsorSlot({
	line,
	onClose,
}: {
	line: SponsorLine | null;
	onClose: () => void;
}) {
	if (!line) {
		return null;
	}
	return (
		<aside
			aria-label="Sponsor"
			className="mx-4 flex h-14 shrink-0 items-center gap-3 rounded-2xl bg-tint pr-1 pl-3 md:mx-6"
		>
			<span className="shrink-0 rounded-full border px-2 py-0.5 font-medium text-muted-foreground text-xs">
				Sponsor
			</span>
			<a
				className="line-clamp-2 min-w-0 flex-1 text-sm leading-5 underline-offset-2 hover:underline"
				href={line.href}
				rel="sponsored noopener noreferrer"
				target="_blank"
			>
				<span className="font-bold">{line.sponsor}</span> {line.text}
				<span className="sr-only"> (opens in a new tab)</span>
			</a>
			<Button
				aria-label={`Hide the sponsor line of ${line.sponsor}`}
				className="size-11 shrink-0 rounded-full"
				onClick={onClose}
				size="icon"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</aside>
	);
}
