// How an Unusual title (#1449) shows its effect: a small mark on its picture,
// and a pill with the effect's name where there is room. In TF2's Unusual
// purple.
import {
	type UnusualEffectView,
	unusualLine,
} from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";
import { SparklesIcon } from "lucide-react";

/** The mark on a tile's picture; the effect is its tooltip. */
export function UnusualMark({
	className,
	unusual,
}: {
	className?: string;
	unusual: UnusualEffectView;
}) {
	const line = unusualLine(unusual);
	return (
		<span
			className={cn(
				"inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-[#8650AC] text-white",
				className
			)}
			title={line}
		>
			<SparklesIcon aria-hidden className="size-3" />
			<span className="sr-only">{line}</span>
		</span>
	);
}

/** "Unusual Effect: Burning Flames". */
export function UnusualPill({ unusual }: { unusual: UnusualEffectView }) {
	return (
		<span className="inline-flex items-center gap-1 rounded-full bg-[#8650AC]/15 px-2 py-0.5 font-medium text-[#8650AC] text-xs dark:text-[#C9A7E0]">
			<SparklesIcon aria-hidden className="size-3" />
			{unusualLine(unusual)}
		</span>
	);
}
