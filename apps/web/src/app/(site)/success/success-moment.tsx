"use client";

import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";

/**
 * Polar only sends the buyer here with a `checkout_id` once the payment has
 * gone through, so that is the confirmation: the big purchase moment plays
 * over the heading once per checkout (a reload or Back does not replay it).
 */
export function SuccessMoment({
	checkoutId,
	children,
}: {
	checkoutId?: string;
	children: ReactNode;
}) {
	const { celebrate, layer } = usePurchaseMoment();
	const anchor = useRef<HTMLSpanElement>(null);

	useEffect(() => {
		if (!checkoutId) {
			return;
		}
		const key = `hype:paid:${checkoutId}`;
		try {
			if (sessionStorage.getItem(key)) {
				return;
			}
			sessionStorage.setItem(key, "1");
		} catch {
			// No storage: it may replay on reload, which is harmless.
		}
		celebrate({
			big: true,
			from: anchor.current,
			label: "Payment received",
			stamp: "Paid",
		});
	}, [checkoutId, celebrate]);

	return (
		<>
			{layer}
			<span className="inline-block" ref={anchor}>
				{children}
			</span>
		</>
	);
}
