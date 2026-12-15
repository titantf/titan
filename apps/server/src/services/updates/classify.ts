// Type and Major flag of a Steam announcement, from its title. The Steam
// group never tagged its posts, so the rules read the headline; they are
// checked against all 388 posts of the group (examples in classify.test.ts).
import type { UpdateType } from "@hype/contracts/updates-limits";

/** First match wins; no match is an announcement. */
const TYPE_RULES: [UpdateType, RegExp][] = [
	// Patch notes: a patch, hotfix, fix or version number, a content update,
	// balance changes.
	[
		"patch",
		/\b(patch(es)?|hotfix|changelog)\b|\b\d+\.\d+\.\d+|\bcontent update \d|\bservers? (are )?updat(ed|ing)\b|\bfix(ed|es)?\b|\b(nerf|buff|rebalance)\b|\b(weapon|revolvers?|engineer|experimental|stats) changes\b|\bthe (small patch|medical upgrade)\b|\bstats (reset|revamp)\b|\bremoved features\b|\blevel tiers\b/i,
	],
	// Promos: free games, bundles, bonuses, coupons and other offers.
	[
		"promo",
		/\bis free\b|\bfree (for|games?|titan|\d)|\bfree\b.*\blimited\b|\bgames for \$|\bcoupon\b|\bbonus\b|\bpromotion\b|\bgiveaway\b|\blifetime donor\b|\bfor free\b|\bgiving away\b/i,
	],
	// Events: seasonal events, holidays, contests, challenges and multipliers.
	[
		"event",
		/\bevent\b|\bsmissmas\b|\bchristmas\b|\bhalloween\b|\bscream fortress\b|\bsummer (wars|challenge)\b|\bvalentine|\bgem rush\b|\bxp\b|\btournament\b|\bdodgeathon\b|\bcontest\b|\bseason of\b|\bnew year|\beid\b|\btour of destruction\b|\bbreak the safe\b|\bcircle of mysteries\b|\btemperature of love\b|\bgrind weekend\b|\bmultiplier\b|\bdouble chest\b|\braid boosts?\b|\blottery #|\bsanta'?s\b|\bcharity\b|\bleague\b|\brewards week\b|\bcurse of the gems\b|\bserver of the week\b|\btgif\b|\bsnowing\b/i,
	],
	// Blog-style posts: reviews, roadmaps, theories, explainers.
	[
		"blog",
		/\bblog\b|\byear in review\b|\broadmap\b|\btheory\b|\bstatistics\b|\bspotlight\b|\bama\b|\bexplained\b|\bhow to\b|\bthis is titan\.tf\b|\bfuture of tf2\b/i,
	],
	// Notices: outages, maintenance, migrations, policies, warnings about scams.
	[
		"announcement",
		/^psa\b|\bscam\b|\bhijack|\bmaintenance\b|\bmigration\b|\bissues?\b|\bback (up|online)\b|\bservices (restored|online)\b|\bare back\b|\bcrash|\bbroken\b|\brecovered\b|\bmoved\b|\bpolicy\b|\blaws\b|\bdisabled\b|\brelocated\b|\bconfirmation\b/i,
	],
	// Features, servers and releases.
	[
		"update",
		/\bupdate[ds]?\b|\bintroducing\b|\bnow (available|playable)\b|\brelease[ds]?\b|\blaunch\b|\bnew\b|\bwelcome to\b|\bis (live|here|back|open)\b|\bwe now host\b|\bredesign\b|\bteaser\b|\btrailer\b|\bbeta\b|\bearly access\b|\brevamp\b|\bmore .*servers\b|\bservers?!?$|\bserver ips\b|\bwiki\b|\b(name paints|player skins|daily raids|posting streaks|credit drops|exp packs|bans page|match hud|commands list|titan plus|custom ip addresses|donation bot|faster connections|watchpoint|machine attacks|website logins|the bomb|database upgrade|cdn setup|winrate|towers|discord)\b/i,
	],
];

/**
 * Major: the big releases and the seasonal events of each year. The group
 * had no "major" mark of its own; these are the posts that opened a season,
 * a holiday event or a new version of the site.
 */
const MAJOR_RE =
	/^(titan\.tf reboot update\b|welcome to (titan 2|summer wars)\b|content update \d+$|grand quest - halloween update|the smissmas update\b|santa'?s workshop: christmas event day 1\b|santa'?s lottey race - christmas event|\[new seasonal event\] break the safe\b|tour of destruction is live\b|limited time event: circle of mysteries\b|season of (feaks|horror)$|introducing the web store\b|attack on teufort beta\b|workshop . official launch\b|\[trailer\] titan 2\b|the zombie survival update\b|machine attacks remastered$)/i;

/** The type of a Steam post. */
export function steamType(title: string): UpdateType {
	for (const [type, re] of TYPE_RULES) {
		if (re.test(title)) {
			return type;
		}
	}
	return "announcement";
}

/** Whether a Steam post is Major. */
export const steamMajor = (title: string): boolean =>
	MAJOR_RE.test(title.trim());

/** Holiday and season names that make a hype record Major. */
const MAJOR_EVENT_RE =
	/\b(smissmas|christmas|halloween|scream fortress|season (of|\d)|summer wars|summer challenge|return of the legends|advent|secret santa|new year)\b/i;

/** Whether a hype record with this title is Major. */
export const hypeMajor = (title: string): boolean => MAJOR_EVENT_RE.test(title);
