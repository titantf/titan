import type { Metadata } from "next";

import { ExchangeView } from "@/components/commerce/exchange-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";

export const metadata: Metadata = {
	description: "Buy gems, and swap them for items and Titan+.",
	title: "Gems",
};

export default function GemsPage() {
	return (
		<RequireSignIn callbackURL="/gems" title="Gems">
			<ExchangeView />
		</RequireSignIn>
	);
}
