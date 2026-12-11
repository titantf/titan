"use client";

import Link from "next/link";

import { useMe } from "@/hooks/use-me";

/** Titan+ block shown to signed-in users without an active Titan+ (legacy home.php). */
export function PlusUpsell() {
	const me = useMe();
	const plusUntil = me.data?.profile?.plusUntil;
	const isPlus =
		typeof plusUntil === "string" && new Date(plusUntil).getTime() > Date.now();
	if (!me.data || isPlus) {
		return null;
	}
	return (
		<section className="bg-brand text-brand-foreground rounded-2xl p-4">
			<h2 className="font-display text-[28px] leading-none font-black uppercase">
				Titan+
			</h2>
			<p className="mt-2 text-sm font-medium">
				Support the servers and unlock cosmetic perks in game and on the
				website, including a profile badge.
			</p>
			<Link
				className="bg-brand-foreground text-brand focus-visible:ring-brand-foreground focus-visible:ring-offset-brand mt-3 inline-flex h-9 items-center rounded-full px-4 text-sm font-bold transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2"
				href="/plus"
			>
				Get Titan+
			</Link>
		</section>
	);
}
