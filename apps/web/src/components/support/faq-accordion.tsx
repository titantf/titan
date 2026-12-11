import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@hype/ui/components/accordion";

import { Prose } from "@/components/site/prose";

/** "Frequently Asked" (featured articles, views DESC). */
export function FaqAccordion({
	items,
}: {
	items: { html: string; number: number; title: string }[];
}) {
	if (items.length === 0) {
		return null;
	}
	return (
		<Accordion className="bg-card rounded-2xl px-4">
			{items.map((a) => (
				<AccordionItem key={a.number} value={String(a.number)}>
					<AccordionTrigger>{a.title}</AccordionTrigger>
					<AccordionContent>
						<Prose html={a.html} />
					</AccordionContent>
				</AccordionItem>
			))}
		</Accordion>
	);
}
