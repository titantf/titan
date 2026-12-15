import { Accordion, Accordions } from "fumadocs-ui/components/accordion";
import { Callout as BaseCallout } from "fumadocs-ui/components/callout";
import { Step, Steps } from "fumadocs-ui/components/steps";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { ComponentProps } from "react";

import { Figure } from "@/components/figure";
import { Mermaid } from "@/components/mermaid";
import { SiteLink } from "@/components/site-link";

/**
 * Callouts as the site draws a notice: a soft fill in the callout's colour,
 * no outline and no side bar (the site is borderless, surfaces read by fill).
 */
function Callout({ className, ...props }: ComponentProps<typeof BaseCallout>) {
	return (
		<BaseCallout
			className={`border-0 bg-[color-mix(in_oklab,var(--callout-color)_12%,var(--color-fd-card))] ps-3 [&>[role=none]]:hidden ${className ?? ""}`}
			{...props}
		/>
	);
}

export function getMDXComponents(components?: MDXComponents) {
	return {
		...defaultMdxComponents,
		Accordion,
		Accordions,
		Callout,
		Figure,
		Mermaid,
		SiteLink,
		Step,
		Steps,
		Tab,
		Tabs,
		...components,
	} satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
	type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
