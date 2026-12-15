"use client";

import { PLUS_SUPPORT } from "@hype/contracts/plus-support";
import Link from "next/link";

import { usePlusActive } from "@/components/site/plus-support-line";

/**
 * Titan+ block in the home rail (legacy home.php): titan.tf runs on Titan+
 * subscriptions, not donations (packages/contracts plus-support.ts).
 * Subscribers see a short thank-you instead.
 */
export function PlusUpsell() {
	const active = usePlusActive();
	if (active === undefined) {
		return null;
	}
	if (active) {
		return (
			<section
				className="rounded-2xl bg-brand/10 p-4 text-sm"
				data-plus-support="thanks"
			>
				<h2 className="font-black font-display text-[20px] uppercase leading-none">
					Titan+
				</h2>
				<p className="mt-2 font-medium">{PLUS_SUPPORT.thanks}</p>
			</section>
		);
	}
	return (
		<section
			className="rounded-2xl bg-brand p-4 text-brand-foreground"
			data-plus-support="upsell"
		>
			<h2 className="font-black font-display text-[28px] uppercase leading-none">
				Titan+
			</h2>
			<p className="mt-2 font-medium text-sm">
				{PLUS_SUPPORT.lead} Subscribers also get cosmetic perks in game and on
				the website.
			</p>
			<Link
				className="mt-3 inline-flex h-9 items-center rounded-full bg-brand-foreground px-4 font-bold text-brand text-sm outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
				href={PLUS_SUPPORT.href}
			>
				{PLUS_SUPPORT.cta}
			</Link>
		</section>
	);
}
