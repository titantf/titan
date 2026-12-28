"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactElement } from "react";

import { NewBadge } from "./new-badge";
import type { MoreTab } from "./sub-nav-more";

/** The menu under a tab bar's More button, open as it loads (LazyMenu). */
export function SubNavMorePopup({
	label,
	scroll,
	tabs,
	trigger,
}: {
	label: string;
	scroll: boolean;
	tabs: MoreTab[];
	trigger: ReactElement;
}) {
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger render={trigger} />
			<DropdownMenuContent
				align="end"
				aria-label={`${label}: more tabs`}
				className="w-48"
			>
				{tabs.map(({ active, href, onClick, putAway, title }) => (
					<DropdownMenuItem
						className={cn(!putAway && "md:hidden")}
						key={href}
						onClick={onClick}
						render={
							<Link
								aria-current={active ? "page" : undefined}
								href={href as Route}
								prefetch={false}
								scroll={scroll}
							/>
						}
					>
						{title}
						<NewBadge href={href} />
						{active ? (
							<CheckIcon aria-hidden="true" className="ml-auto" />
						) : null}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
