import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import "@/birthday-cake.css";

/**
 * The birthday gift box: night blue, with a ribbon and bow that wear the 2026
 * gradient, drawn four times wider than the ribbon and drifting slowly so only
 * a couple of colours show at once. It bobs and its lid lifts on hover.
 * Styles: `.bday-box` in birthday-cake.css.
 */
export function BirthdayBox({
	size = 96,
	className,
}: {
	size?: number;
	className?: string;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn("bday-box", className)}
			style={{ "--s": `${size}px` } as CSSProperties}
		>
			<span className="bday-box-lid">
				<span className="bday-box-bow">
					<i />
					<i />
				</span>
				<span className="bday-ribbon bday-ribbon-v" />
			</span>
			<span className="bday-box-body">
				<span className="bday-ribbon bday-ribbon-v" />
			</span>
		</span>
	);
}
