import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

/**
 * The yearly birthday package: a gift box in night blue whose ribbon and bow
 * wear the 2026 gradient, drawn four times wider than the ribbon and drifting
 * slowly so only a couple of colours show at once. Waiting packages bob and
 * their lid lifts on hover; opened ones sit open and still.
 * Styles: `.bday-box` in birthday.css.
 */
export function BirthdayBox({
	size = 96,
	opened = false,
	className,
}: {
	size?: number;
	opened?: boolean;
	className?: string;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn("bday-box", className)}
			data-opened={opened ? "" : undefined}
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
