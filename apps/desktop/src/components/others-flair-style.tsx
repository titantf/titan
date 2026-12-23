import { othersOffRule } from "@hype/site/components/flair/flair-owner";

import { useAccount } from "../lib/queries";

/**
 * The website's rule for "Show other players' flair" off: it only matches
 * while lib/others-flair.ts has it off, and never hides your own.
 */
export function OthersFlairStyle() {
	return <style>{othersOffRule(useAccount().data?.user.steamId)}</style>;
}
