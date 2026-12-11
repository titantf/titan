import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { HandshakeIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { RENOWN_PROMO_COPY, renownPromoHref } from "./renown-promo";
import { SITE_ALERT_COLOR_CLASSES } from "./site-alert-colors";

/**
 * The Renown cross-promotion as an announcement card: same shape, type and
 * button as `SiteAlertCard`, in the grey ("light") fill so it reads as a
 * neighbour of the staff announcements, not one of them. Shown in the same
 * places (right column, corner pill) through `site-alert-deck.tsx`; also the
 * preview on /admin/alerts.
 */
export function RenownPromoCard({
	onDismiss,
	className,
	footer,
	resting = false,
}: {
	onDismiss?: () => void;
	className?: string;
	footer?: ReactNode;
	/** In the announcement stack and not the card that is up. */
	resting?: boolean;
}) {
	return (
		<section
			aria-label="Sister community: Renown"
			className={cn(
				"relative overflow-hidden rounded-2xl",
				SITE_ALERT_COLOR_CLASSES.light,
				className
			)}
			data-promo="renown"
		>
			{onDismiss ? (
				<Button
					aria-label="Dismiss"
					className="absolute top-2 right-2 rounded-full text-current hover:bg-current/15 hover:text-current"
					onClick={onDismiss}
					size="icon-sm"
					variant="ghost"
				>
					<XIcon />
				</Button>
			) : null}
			<div
				className="p-4"
				data-slot={resting ? undefined : "site-alert-content"}
			>
				<p className="flex items-center gap-1.5 pr-8 text-[11px] font-bold tracking-[0.14em] uppercase">
					<HandshakeIcon aria-hidden="true" className="size-3.5 shrink-0" />
					{RENOWN_PROMO_COPY.eyebrow}
				</p>
				<h2 className="font-display mt-2.5 text-[22px] leading-none font-extrabold [overflow-wrap:anywhere] uppercase">
					{RENOWN_PROMO_COPY.title}
				</h2>
				<div className="site-alert-message mt-2 text-sm leading-snug">
					<p>{RENOWN_PROMO_COPY.body}</p>
					<p data-cta>
						<a href={renownPromoHref()} rel="noopener" target="_blank">
							{RENOWN_PROMO_COPY.cta}
							<span className="sr-only"> (opens in a new tab)</span>
						</a>
					</p>
				</div>
				{footer}
			</div>
		</section>
	);
}
