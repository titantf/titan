import type { ReactNode } from "react";

import { ChanceGames } from "@/components/age/chance-games";

export default function FortuneLayout({ children }: { children: ReactNode }) {
	// Edge to edge: the machine has the line about winnings.
	return <ChanceGames note={false}>{children}</ChanceGames>;
}
