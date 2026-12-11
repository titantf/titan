import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import type { Service } from "./service";
import { serviceMetal } from "./service";

const SIZES = { xs: 26, sm: 38, md: 60, lg: 96, xl: 136 } as const;

/**
 * The years-of-service patch: a shield in the team colour with the number of
 * years, its rim a metal that gets better with age. First Generation players
 * wear a night-blue shield marked "1st Gen". A recruit has no patch yet, so
 * nothing renders unless `ghost` asks for the blank.
 * Styles: `.service-patch` in achievements.css.
 */
export function ServicePatch({
	service,
	size = "md",
	ghost = false,
	pop = false,
	className,
}: {
	service: Service | { kind: "years"; years: number };
	size?: keyof typeof SIZES;
	/** A patch not earned yet: the outline and its number, no colour. */
	ghost?: boolean;
	pop?: boolean;
	className?: string;
}) {
	if (service.kind === "recruit" && !ghost) {
		return null;
	}
	const firstGen = service.kind === "first-gen";
	const years = service.kind === "years" ? service.years : 1;
	const unit = years === 1 ? "Year" : "Years";
	const label = firstGen
		? "First Generation"
		: `${years} ${unit.toLowerCase()} of service`;
	const big = firstGen ? "1st" : String(years);
	const small = firstGen ? "Gen" : unit;
	return (
		<span
			aria-label={ghost ? `${label}, not earned yet` : label}
			className={cn("service-patch", className)}
			data-digits={String(years).length}
			data-first-gen={firstGen ? "" : undefined}
			data-ghost={ghost ? "" : undefined}
			data-metal={firstGen ? "gold" : serviceMetal(years)}
			data-pop={pop ? "" : undefined}
			role="img"
			style={{ "--s": `${SIZES[size]}px` } as CSSProperties}
			title={ghost ? undefined : label}
		>
			<span aria-hidden="true" className="service-patch-face">
				<span className="service-patch-num">{big}</span>
				{SIZES[size] >= SIZES.sm ? (
					<span className="service-patch-unit">{small}</span>
				) : null}
			</span>
		</span>
	);
}
