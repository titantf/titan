/**
 * The figures of the docs (`<Figure name="..." />`) for the web app.
 *
 * The registry (names, sizes, alt texts) and the SVG files belong to the docs
 * content in apps/fumadocs: `src/lib/figures.ts` and `public/figures`. The
 * files are imported here so the bundler copies them into this app's build
 * (hashed, cached for good) instead of a second copy living in apps/web.
 * `Record<FigureName, ...>` makes a figure added to the registry without an
 * entry here a type error.
 */
import type { StaticImageData } from "next/image";
import apiDark from "../../../../fumadocs/public/figures/api.dark.svg";
import apiLight from "../../../../fumadocs/public/figures/api.light.svg";
import apiIdempotencyDark from "../../../../fumadocs/public/figures/api-idempotency.dark.svg";
import apiIdempotencyLight from "../../../../fumadocs/public/figures/api-idempotency.light.svg";
import boostStackDark from "../../../../fumadocs/public/figures/boost-stack.dark.svg";
import boostStackLight from "../../../../fumadocs/public/figures/boost-stack.light.svg";
import breakTheSafeRoundDark from "../../../../fumadocs/public/figures/break-the-safe-round.dark.svg";
import breakTheSafeRoundLight from "../../../../fumadocs/public/figures/break-the-safe-round.light.svg";
import casinoDark from "../../../../fumadocs/public/figures/casino.dark.svg";
import casinoLight from "../../../../fumadocs/public/figures/casino.light.svg";
import challengeSetStatesDark from "../../../../fumadocs/public/figures/challenge-set-states.dark.svg";
import challengeSetStatesLight from "../../../../fumadocs/public/figures/challenge-set-states.light.svg";
import coinflipRoundDark from "../../../../fumadocs/public/figures/coinflip-round.dark.svg";
import coinflipRoundLight from "../../../../fumadocs/public/figures/coinflip-round.light.svg";
import commitRevealDark from "../../../../fumadocs/public/figures/commit-reveal.dark.svg";
import commitRevealLight from "../../../../fumadocs/public/figures/commit-reveal.light.svg";
import communityDark from "../../../../fumadocs/public/figures/community.dark.svg";
import communityLight from "../../../../fumadocs/public/figures/community.light.svg";
import currenciesMapDark from "../../../../fumadocs/public/figures/currencies-map.dark.svg";
import currenciesMapLight from "../../../../fumadocs/public/figures/currencies-map.light.svg";
import economyDark from "../../../../fumadocs/public/figures/economy.dark.svg";
import economyLight from "../../../../fumadocs/public/figures/economy.light.svg";
import eventReviewDark from "../../../../fumadocs/public/figures/event-review.dark.svg";
import eventReviewLight from "../../../../fumadocs/public/figures/event-review.light.svg";
import gemsToMetalOrderDark from "../../../../fumadocs/public/figures/gems-to-metal-order.dark.svg";
import gemsToMetalOrderLight from "../../../../fumadocs/public/figures/gems-to-metal-order.light.svg";
import gettingStartedDark from "../../../../fumadocs/public/figures/getting-started.dark.svg";
import gettingStartedLight from "../../../../fumadocs/public/figures/getting-started.light.svg";
import helpDark from "../../../../fumadocs/public/figures/help.dark.svg";
import helpLight from "../../../../fumadocs/public/figures/help.light.svg";
import houseCutDark from "../../../../fumadocs/public/figures/house-cut.dark.svg";
import houseCutLight from "../../../../fumadocs/public/figures/house-cut.light.svg";
import jackpotRoundEndDark from "../../../../fumadocs/public/figures/jackpot-round-end.dark.svg";
import jackpotRoundEndLight from "../../../../fumadocs/public/figures/jackpot-round-end.light.svg";
import legalDark from "../../../../fumadocs/public/figures/legal.dark.svg";
import legalLight from "../../../../fumadocs/public/figures/legal.light.svg";
import levelCurveDark from "../../../../fumadocs/public/figures/level-curve.dark.svg";
import levelCurveLight from "../../../../fumadocs/public/figures/level-curve.light.svg";
import lotteryWeekDark from "../../../../fumadocs/public/figures/lottery-week.dark.svg";
import lotteryWeekLight from "../../../../fumadocs/public/figures/lottery-week.light.svg";
import marketListingLifecycleDark from "../../../../fumadocs/public/figures/market-listing-lifecycle.dark.svg";
import marketListingLifecycleLight from "../../../../fumadocs/public/figures/market-listing-lifecycle.light.svg";
import progressSyncDark from "../../../../fumadocs/public/figures/progress-sync.dark.svg";
import progressSyncLight from "../../../../fumadocs/public/figures/progress-sync.light.svg";
import progressionDark from "../../../../fumadocs/public/figures/progression.dark.svg";
import progressionLight from "../../../../fumadocs/public/figures/progression.light.svg";
import reportEvidenceDark from "../../../../fumadocs/public/figures/report-evidence.dark.svg";
import reportEvidenceLight from "../../../../fumadocs/public/figures/report-evidence.light.svg";
import rulesDark from "../../../../fumadocs/public/figures/rules.dark.svg";
import rulesLight from "../../../../fumadocs/public/figures/rules.light.svg";
import seedHmacDrawDark from "../../../../fumadocs/public/figures/seed-hmac-draw.dark.svg";
import seedHmacDrawLight from "../../../../fumadocs/public/figures/seed-hmac-draw.light.svg";
import sellBackPriceDark from "../../../../fumadocs/public/figures/sell-back-price.dark.svg";
import sellBackPriceLight from "../../../../fumadocs/public/figures/sell-back-price.light.svg";
import serverRowDark from "../../../../fumadocs/public/figures/server-row.dark.svg";
import serverRowLight from "../../../../fumadocs/public/figures/server-row.light.svg";
import serversDark from "../../../../fumadocs/public/figures/servers.dark.svg";
import serversLight from "../../../../fumadocs/public/figures/servers.light.svg";
import signInWithSteamDark from "../../../../fumadocs/public/figures/sign-in-with-steam.dark.svg";
import signInWithSteamLight from "../../../../fumadocs/public/figures/sign-in-with-steam.light.svg";
import sponsoredServerOrderDark from "../../../../fumadocs/public/figures/sponsored-server-order.dark.svg";
import sponsoredServerOrderLight from "../../../../fumadocs/public/figures/sponsored-server-order.light.svg";
import ticketStatusesDark from "../../../../fumadocs/public/figures/ticket-statuses.dark.svg";
import ticketStatusesLight from "../../../../fumadocs/public/figures/ticket-statuses.light.svg";
import titanPlusKeysOrderDark from "../../../../fumadocs/public/figures/titan-plus-keys-order.dark.svg";
import titanPlusKeysOrderLight from "../../../../fumadocs/public/figures/titan-plus-keys-order.light.svg";
import titanWeekDark from "../../../../fumadocs/public/figures/titan-week.dark.svg";
import titanWeekLight from "../../../../fumadocs/public/figures/titan-week.light.svg";
import tradeOfferLifecycleDark from "../../../../fumadocs/public/figures/trade-offer-lifecycle.dark.svg";
import tradeOfferLifecycleLight from "../../../../fumadocs/public/figures/trade-offer-lifecycle.light.svg";
import workshopOutcomesDark from "../../../../fumadocs/public/figures/workshop-outcomes.dark.svg";
import workshopOutcomesLight from "../../../../fumadocs/public/figures/workshop-outcomes.light.svg";
import type { FigureName } from "../../../../fumadocs/src/lib/figures";

export {
	type FigureEntry,
	type FigureName,
	figures,
	isFigureName,
} from "../../../../fumadocs/src/lib/figures";

export interface FigureFiles {
	dark: StaticImageData;
	light: StaticImageData;
}

export const figureFiles: Record<FigureName, FigureFiles> = {
	api: { dark: apiDark, light: apiLight },
	"api-idempotency": { dark: apiIdempotencyDark, light: apiIdempotencyLight },
	"boost-stack": { dark: boostStackDark, light: boostStackLight },
	"break-the-safe-round": {
		dark: breakTheSafeRoundDark,
		light: breakTheSafeRoundLight,
	},
	casino: { dark: casinoDark, light: casinoLight },
	"challenge-set-states": {
		dark: challengeSetStatesDark,
		light: challengeSetStatesLight,
	},
	"coinflip-round": { dark: coinflipRoundDark, light: coinflipRoundLight },
	"commit-reveal": { dark: commitRevealDark, light: commitRevealLight },
	community: { dark: communityDark, light: communityLight },
	"currencies-map": { dark: currenciesMapDark, light: currenciesMapLight },
	economy: { dark: economyDark, light: economyLight },
	"event-review": { dark: eventReviewDark, light: eventReviewLight },
	"gems-to-metal-order": {
		dark: gemsToMetalOrderDark,
		light: gemsToMetalOrderLight,
	},
	"getting-started": { dark: gettingStartedDark, light: gettingStartedLight },
	help: { dark: helpDark, light: helpLight },
	"house-cut": { dark: houseCutDark, light: houseCutLight },
	"jackpot-round-end": {
		dark: jackpotRoundEndDark,
		light: jackpotRoundEndLight,
	},
	legal: { dark: legalDark, light: legalLight },
	"level-curve": { dark: levelCurveDark, light: levelCurveLight },
	"lottery-week": { dark: lotteryWeekDark, light: lotteryWeekLight },
	"market-listing-lifecycle": {
		dark: marketListingLifecycleDark,
		light: marketListingLifecycleLight,
	},
	"progress-sync": { dark: progressSyncDark, light: progressSyncLight },
	progression: { dark: progressionDark, light: progressionLight },
	"report-evidence": { dark: reportEvidenceDark, light: reportEvidenceLight },
	rules: { dark: rulesDark, light: rulesLight },
	"seed-hmac-draw": { dark: seedHmacDrawDark, light: seedHmacDrawLight },
	"sell-back-price": { dark: sellBackPriceDark, light: sellBackPriceLight },
	"server-row": { dark: serverRowDark, light: serverRowLight },
	servers: { dark: serversDark, light: serversLight },
	"sign-in-with-steam": {
		dark: signInWithSteamDark,
		light: signInWithSteamLight,
	},
	"sponsored-server-order": {
		dark: sponsoredServerOrderDark,
		light: sponsoredServerOrderLight,
	},
	"ticket-statuses": { dark: ticketStatusesDark, light: ticketStatusesLight },
	"titan-plus-keys-order": {
		dark: titanPlusKeysOrderDark,
		light: titanPlusKeysOrderLight,
	},
	"titan-week": { dark: titanWeekDark, light: titanWeekLight },
	"trade-offer-lifecycle": {
		dark: tradeOfferLifecycleDark,
		light: tradeOfferLifecycleLight,
	},
	"workshop-outcomes": {
		dark: workshopOutcomesDark,
		light: workshopOutcomesLight,
	},
};
