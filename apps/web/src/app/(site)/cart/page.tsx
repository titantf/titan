import type { Metadata } from "next";

import { CartView } from "@/components/commerce/cart-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";

export const metadata: Metadata = { title: "Cart" };

export default function CartPage() {
	return (
		<RequireSignIn callbackURL="/cart" title="Cart">
			<CartView />
		</RequireSignIn>
	);
}
