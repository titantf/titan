import type { Metadata } from "next";

import { ExchangeView } from "@/components/commerce/exchange-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";

export const metadata: Metadata = {
	description: "Convert gems into credits or TF2 metal.",
	title: "Gems Exchange",
};

export default function GemsPage() {
	return (
		<RequireSignIn callbackURL="/gems" title="Gems Exchange">
			<ExchangeView />
		</RequireSignIn>
	);
}
