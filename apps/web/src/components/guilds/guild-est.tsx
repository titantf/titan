import { guildEst } from "@hype/contracts/guilds-est";

/**
 * "Est. Dec 2026": the month a guild was created, with the whole day on
 * hover. Draws nothing when the guild has no usable creation date.
 * `short` leaves the "Est." out, for a column whose head already says it.
 * `lead` is drawn before the date (a separator that goes when the date does).
 */
export function GuildEst({
	className,
	createdAt,
	lead = "",
	short = false,
}: {
	className?: string;
	createdAt: string | null | undefined;
	lead?: string;
	short?: boolean;
}) {
	const est = guildEst(createdAt);
	if (!est) {
		return null;
	}
	return (
		<>
			{lead}
			<time className={className} dateTime={est.iso} title={est.full}>
				{short ? est.short : est.label}
			</time>
		</>
	);
}
