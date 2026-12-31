import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/**
 * A server admin card with a title bar: the title, optional `header` content
 * after it (filters, actions; lay them out with `headerClassName`), then the
 * body. `contentClassName="px-0"` lets a table run edge to edge.
 */
export function PanelCard({
	children,
	className,
	contentClassName,
	header,
	headerClassName,
	title,
}: {
	children: ReactNode;
	className?: string;
	contentClassName?: string;
	header?: ReactNode;
	headerClassName?: string;
	title: string;
}) {
	return (
		<Card className={cn("gap-0 py-0", className)}>
			<CardHeader className={cn("border-b py-3", headerClassName)}>
				<CardTitle className="text-sm">{title}</CardTitle>
				{header}
			</CardHeader>
			<CardContent className={contentClassName}>{children}</CardContent>
		</Card>
	);
}
