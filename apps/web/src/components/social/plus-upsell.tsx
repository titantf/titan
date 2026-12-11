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
		<section className="rounded-2xl bg-brand p-4 text-brand-foreground">
			<h2 className="font-black font-display text-[28px] uppercase leading-none">
				Titan+
			</h2>
			<p className="mt-2 font-medium text-sm">
				Support the servers and unlock cosmetic perks in game and on the
				website, including a profile badge.
			</p>
			<Link
				className="mt-3 inline-flex h-9 items-center rounded-full bg-brand-foreground px-4 font-bold text-brand text-sm outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
				href="/plus"
			>
				Get Titan+
			</Link>
		</section>
	);
}
