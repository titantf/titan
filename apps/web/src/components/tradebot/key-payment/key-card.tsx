"use client";

import {
	Card,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { ReactNode } from "react";

/**
 * The card every state of the Keys tab renders: an optional icon before the
 * title, the description, the state's own `<CardContent>` as children, then
 * an optional footer.
 */
export function KeyCard({
	children,
	description,
	footer,
	footerClassName,
	icon,
	title,
	titleClassName = icon ? "flex items-center gap-2" : undefined,
}: {
	children?: ReactNode;
	description: ReactNode;
	footer?: ReactNode;
	footerClassName?: string;
	icon?: ReactNode;
	title: ReactNode;
	titleClassName?: string;
}) {
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle className={titleClassName}>
					{icon}
					{title}
				</CardTitle>
				<CardDescription>{description}</CardDescription>
			</CardHeader>
			{children}
			{footer ? (
				<CardFooter className={footerClassName}>{footer}</CardFooter>
			) : null}
		</Card>
	);
}
