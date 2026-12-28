// The parts that the Collection Book, the pet book and the MvM Book share. They
// have a file of their own: a page with one book does not load the other ones.
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { BookOpenIcon, LockIcon } from "lucide-react";
import type { ReactNode } from "react";
import { formatPercent, percentTone } from "./constants";

/** A private inventory, or nobody by that name. */
export function NoBook({
	message,
	status,
}: {
	message: string;
	status: number;
}) {
	const hidden = status === 403;
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					{hidden ? <LockIcon /> : <BookOpenIcon />}
				</EmptyMedia>
				<EmptyTitle>{hidden ? "Private inventory" : "Not found"}</EmptyTitle>
				<EmptyDescription>{message}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

/** On a profile (#3638): the switch between the views, and how full it is. */
export function BookTabTop({
	about,
	buttons = null,
	children,
	percent,
}: {
	about: string;
	/** What the viewer can do with their own. */
	buttons?: ReactNode;
	/** The switch. */
	children: ReactNode;
	percent: number | null;
}) {
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap items-center gap-2">
				{children}
				<div className="ml-auto flex flex-wrap items-center gap-2">
					{buttons}
				</div>
			</div>
			<p className="text-muted-foreground text-sm">
				{about}
				{percent === null ? null : (
					<span
						className={cn("font-semibold tabular-nums", percentTone(percent))}
					>
						{" "}
						{formatPercent(percent)} complete.
					</span>
				)}
			</p>
		</div>
	);
}
