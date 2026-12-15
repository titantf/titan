import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CurrencyPreviewBoard } from "./currency-preview-board";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Currency preview",
};

/**
 * Dev only: the three 3D currencies (credits, lucky coins, gems) live in
 * WebGL, as spinning icons and as stills, at the sizes the site uses. Used
 * for screenshots and design review. Production answers 404.
 */
export default function CurrencyPreviewPage() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return <CurrencyPreviewBoard />;
}
