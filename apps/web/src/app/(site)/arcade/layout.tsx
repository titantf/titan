import type { ReactNode } from "react";

import { ArcadeBack } from "@/components/arcade/arcade-back";

/**
 * Every page under /arcade gets the same "Back to <parent>" row in the same
 * spot, rendered once here: a game goes back to the Arcade, a game's history,
 * fairness or round page back to the game. The Arcade itself shows none.
 */
export default function ArcadeLayout({ children }: { children: ReactNode }) {
	return (
		<div className="relative">
			<ArcadeBack />
			{children}
		</div>
	);
}
