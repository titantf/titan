"use client";

import type { PayOptions } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { ChevronDownIcon, CreditCardIcon, KeyRoundIcon } from "lucide-react";

/**
 * "Pay With" dropdown: PayPal.me (USD) or Steam trade offer (keys; only when
 * the site has a trade link). Manual reconciliation.
 */
export function PayWith({
	pay,
	invoiceNumber,
}: {
	pay: PayOptions;
	invoiceNumber?: number;
}) {
	return (
		<div className="space-y-1.5">
			<DropdownMenu>
				<DropdownMenuTrigger render={<Button size="sm" />}>
					Pay with <ChevronDownIcon />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start">
					<DropdownMenuItem
						render={
							<a href={pay.paypal} rel="noopener noreferrer" target="_blank" />
						}
					>
						<CreditCardIcon /> PayPal (USD)
					</DropdownMenuItem>
					{pay.steam ? (
						<DropdownMenuItem
							render={
								<a href={pay.steam} rel="noopener noreferrer" target="_blank" />
							}
						>
							<KeyRoundIcon /> Steam trade offer
							{pay.keys ? ` (${pay.keys} keys)` : ""}
						</DropdownMenuItem>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
			{invoiceNumber ? (
				<p className="text-muted-foreground text-xs">
					Include <span className="font-mono">#{invoiceNumber}</span> in the
					payment note. Payments may take up to 24 hours to reflect.
				</p>
			) : null}
		</div>
	);
}
