import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";

/** Done or still to do, in front of a line of a checklist (#5177). */
export function DoneMark({ done }: { done: boolean }) {
	const Icon = done ? CheckIcon : LockIcon;
	return (
		<span
			className={cn(
				"inline-flex size-5 shrink-0 items-center justify-center rounded-full",
				done
					? "bg-success text-background"
					: "bg-tint-strong text-muted-foreground"
			)}
		>
			<Icon aria-hidden="true" className="size-3" />
			<span className="sr-only">{done ? "Done: " : "Still to do: "}</span>
		</span>
	);
}
