import type { Metadata } from "next";

import { CartView } from "@/components/commerce/cart-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "Cart" };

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
