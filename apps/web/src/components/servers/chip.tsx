import type { ReactNode } from "react";

const CHIP =
	"inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-tint px-3 text-sm outline-none transition-colors hover:bg-tint-strong focus-visible:ring-3 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background";

/** A pill that toggles (filters, the lobby's Shelves and All servers). */
export function Chip({
	pressed,
	onPress,
	children,
}: {
	pressed: boolean;
	onPress: () => void;
	children: ReactNode;
}) {
	return (
		<button
			aria-pressed={pressed}
			className={CHIP}
			onClick={onPress}
			type="button"
		>
			{children}
		</button>
	);
}
