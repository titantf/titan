import type { GuildContractWeek } from "@hype/contracts/guild-contracts";

/**
 * The week's contracts for root in a guild they are not in: the answer holds
 * the reader's own run and share, and neither says a thing about this guild.
 * Without them the cards list the plain tasks.
 */
export const withoutViewer = (week: GuildContractWeek): GuildContractWeek => ({
	...week,
	contracts: week.contracts.map((contract) => ({
		...contract,
		mine: null,
		run: undefined,
	})),
});
