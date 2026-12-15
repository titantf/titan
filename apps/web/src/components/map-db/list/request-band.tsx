import type { Route } from "next";
import Link from "next/link";

import { MapRequestForm } from "@/components/servers/map-request-form";

/**
 * The map request form, after the wall so it never competes with the
 * pictures (and below the list on a phone). `#request` is its anchor.
 */
export function RequestBand() {
	return (
		<section
			aria-labelledby="request-title"
			className="mt-16 grid scroll-mt-20 gap-6 lg:grid-cols-[1fr_minmax(0,420px)] lg:gap-10"
			id="request"
		>
			<div className="space-y-3 lg:pt-4">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="request-title"
				>
					Missing a map?
				</h2>
				<p className="max-w-prose text-muted-foreground text-sm">
					Ask us to add a map, update one to a new version or take one off our
					servers. Staff read every request and you can follow yours here.
				</p>
				<p className="max-w-prose text-muted-foreground text-sm">
					Made a map yourself?{" "}
					<Link
						className="font-medium text-brand-text hover:underline"
						href={"/workshop/new" as Route}
					>
						Submit it in the Workshop
					</Link>{" "}
					so players can try and rate it.
				</p>
			</div>
			<MapRequestForm />
		</section>
	);
}
