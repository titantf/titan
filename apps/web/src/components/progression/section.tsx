import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { ReactNode } from "react";

/** Dense card section with a title, optional hint/count and a flush body. */
export function Section({
	title,
	description,
	action,
	children,
}: {
	title: ReactNode;
	description?: ReactNode;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Card className="gap-0 py-0" size="sm">
			<CardHeader className="border-b py-3">
				<CardTitle className="text-sm">{title}</CardTitle>
				{description ? (
					<CardDescription className="text-xs">{description}</CardDescription>
				) : null}
				{action ? <CardAction>{action}</CardAction> : null}
			</CardHeader>
			<CardContent className="px-0">{children}</CardContent>
		</Card>
	);
}

export function SectionEmpty({ children }: { children: ReactNode }) {
	return (
		<p className="px-3 py-6 text-center text-muted-foreground text-sm">
			{children}
		</p>
	);
}
