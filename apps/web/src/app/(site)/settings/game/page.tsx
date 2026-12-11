import type { Metadata } from "next";

import { GameSettings } from "./game-settings";

export const metadata: Metadata = { title: "Game settings" };

export default function GameSettingsPage() {
	return <GameSettings />;
}
