import { Button } from "@hype/ui/components/button";
import type { MouseEvent } from "react";

import type { Keep } from "@/lib/kept-choices";

import type { MissingAmount } from "./cart-change";
import { CartTotal } from "./shop-price";
import { GetCurrencyButton, MissingNote } from "./swap/get-currency-button";
import type { Cart } from "./types";

/** Pays the cart, or gets what the player is short of (#2057, #233). */
export function CheckoutButton({
	busy,
	cart,
	keep,
	label,
	missing,
	onClick,
	saving,
	signedIn,
}: {
	busy: boolean;
	cart: Cart;
	/** What the player picked, kept while they get the rest. */
	keep: Keep;
	label: string;
	/** null: the player can pay all of it. */
	missing: MissingAmount | null;
	onClick: (event: MouseEvent<HTMLElement>) => void;
	/** An amount on the page is still on its way to the server. */
	saving: boolean;
	signedIn: boolean;
}) {
	const short = signedIn ? missing : null;
	return (
		<>
			{short ? <MissingNote {...short} /> : null}
			{short && !saving ? (
				<GetCurrencyButton
					{...short}
					back="/cart"
					className="w-full"
					keep={keep}
				/>
			) : (
				<Button
					busy={busy}
					className="w-full"
					disabled={saving || missing !== null}
					onClick={onClick}
				>
					{label}
					<span className="inline-flex items-center gap-1">
						(<CartTotal cart={cart} />)
					</span>
				</Button>
			)}
		</>
	);
}
