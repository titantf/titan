import type { Metadata } from "next";

import { CartView } from "@/components/commerce/cart-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { sectionImage } from "@/lib/og/sections";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"The items you put in your cart in the titan.tf shop, ready to pay.",
	image: sectionImage("shop"),
	path: "/cart",
	title: "Cart",
});

export default function CartPage() {
	return (
		<RequireSignIn
			callbackURL="/cart"
			description="Sign in with Steam to see the items you put in your cart."
			title="Cart"
		>
			<CartView />
		</RequireSignIn>
	);
}
