import type { NextConfig } from "next";

type Rules = NonNullable<NonNullable<NextConfig["turbopack"]>["rules"]>;
type RuleItem = Extract<Rules[string], { loaders?: unknown }>;
type Loader = NonNullable<RuleItem["loaders"]>[number];

export const VARLOCK_RULE = "*.{js,jsx,ts,tsx,mjs,mts}";

const isRuleItem = (entry: unknown): entry is RuleItem =>
	typeof entry === "object" && entry !== null && "loaders" in entry;

/**
 * Browser modules: unchanged in `next dev` (which does not inline ENV values
 * into plain modules, so they still need varlock's runtime); in a production
 * build the stripper runs after varlock's loader (loaders run last-to-first).
 */
function browserRules(loaders: Loader[], stripper: string): RuleItem[] {
	return [
		{ condition: { all: ["browser", { not: "production" }] }, loaders },
		{
			condition: { all: ["browser", "production"] },
			loaders: [stripper, ...loaders],
		},
	];
}

/**
 * Varlock's Turbopack rule for every JS/TS module. Server modules keep it as
 * is; production browser modules also run `stripper`
 * (varlock-browser-loader.cjs), which drops varlock's server init guard and
 * the `@/env` imports whose values varlock inlined. Without it, verbatim
 * module syntax keeps `import { ENV } from "@/env"` as a side-effect import
 * and varlock's whole runtime (with a Buffer polyfill) lands in first-load JS.
 *
 * Handles both shapes the varlock plugin emits: one rule for every context
 * (Next 15) and the Next 16 list of `browser` / `not browser` rules.
 */
export function splitVarlockRule(
	config: NextConfig,
	stripper: string
): NextConfig {
	const rule = config.turbopack?.rules?.[VARLOCK_RULE];
	let rules: RuleItem[] | undefined;
	if (Array.isArray(rule)) {
		const items = rule.filter(isRuleItem);
		const browser = items.find((item) => item.condition === "browser");
		if (items.length === rule.length && browser?.loaders) {
			const { loaders } = browser;
			rules = items.flatMap((item) =>
				item === browser ? browserRules(loaders, stripper) : [item]
			);
		}
	} else if (isRuleItem(rule) && rule.loaders && !rule.condition) {
		const { loaders } = rule;
		rules = [
			{ condition: { not: "browser" }, loaders },
			...browserRules(loaders, stripper),
		];
	}
	if (!rules) {
		return config;
	}
	return {
		...config,
		turbopack: {
			...config.turbopack,
			rules: { ...config.turbopack?.rules, [VARLOCK_RULE]: rules },
		},
	};
}
