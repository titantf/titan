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
					className="font-display text-2xl leading-none font-extrabold uppercase"
					id="request-title"
				>
					Missing a map?
				</h2>
				<p className="text-muted-foreground max-w-prose text-sm">
					Ask us to add a map, update one to a new version or take one off our
					servers. Staff read every request and you can follow yours here.
				</p>
				<p className="text-muted-foreground max-w-prose text-sm">
					Made a map yourself?{" "}
					<Link
						className="text-brand-text font-medium hover:underline"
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
