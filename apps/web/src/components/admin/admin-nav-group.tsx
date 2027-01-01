"use client";

import type { StaffQueues } from "@hype/contracts/staff-queues";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { IntentLink } from "@/components/site/intent-link";
import { useSection } from "@/components/site/nav-children";
import { NavFlyout } from "@/components/site/nav-flyout";
import {
	FOCUS,
	ICON_BOX,
	order,
	RowIcon,
	rowClass,
} from "@/components/site/nav-row";
import type { AdminNavGroup as NavGroup } from "@/config/admin-nav";
import { sectionHref, waitingOn } from "@/config/admin-nav-bar";

const shown = (count: number) => (count > 99 ? "99+" : String(count));

/** Work waiting on a page, after its name: in the tree and in the flyout. */
function Waiting({ className, count }: { className?: string; count: number }) {
	if (count <= 0) {
		return null;
	}
	return (
		<span
			className={cn(
				"shrink-0 font-semibold text-[13px] text-brand-text tabular-nums",
				className
			)}
		>
			{shown(count)}
			<span className="sr-only"> waiting</span>
		</span>
	);
}

/**
 * One staff section as a row of the site's rail (nav-row.tsx, rail.css):
 * the section's icon and name, the work waiting in it as the icon's badge.
 * Its pages work like a site row's pages (nav-flyout.tsx, nav-children.tsx):
 * a tree under the row while you are on one of them and the rail stands open
 * (the chevron opens or shuts it), and a flyout beside the rail while the
 * pointer rests on a shut row. The row itself opens the section's first page,
 * as its phone tab does.
 */
export function AdminNavGroup({
	activeHref,
	group,
	index,
	pathname,
	queues,
}: {
	activeHref: string | null;
	group: NavGroup;
	/** Place of the row in the rail: the order its label fades in. */
	index: number;
	pathname: string;
	queues: StaffQueues | undefined;
}) {
	const section = useSection(pathname);
	const href = sectionHref(group);
	const waitingAt = (page: string) =>
		waitingOn(
			group.items.filter((i) => i.href === page),
			queues
		);
	const waiting = waitingOn(group.items, queues);
	const inGroup = group.items.some((i) => i.href === activeHref);
	const pages = group.items.length > 1;

	const link = (
		<IntentLink
			aria-current={!pages && inGroup ? "page" : undefined}
			className={cn(
				rowClass("rail"),
				inGroup && "font-bold",
				pages && "rail-row-group"
			)}
			data-active={inGroup || undefined}
			href={href}
			style={order(index)}
			title={waiting > 0 ? `${group.title}: ${waiting} waiting` : group.title}
		>
			<span className={ICON_BOX}>
				<RowIcon active={inGroup} badge={waiting} icon={group.icon} />
			</span>
			<span className="rail-label">{group.title}</span>
		</IntentLink>
	);
	if (!pages) {
		return <li>{link}</li>;
	}
	return (
		<li>
			<NavFlyout
				aside={(page) => <Waiting count={waitingAt(page)} />}
				expanded={section.expanded(inGroup)}
				head={false}
				href={href}
				isOpen={(page) => page === activeHref}
				items={group.items.map(({ href: page, icon, title }) => ({
					href: page,
					icon,
					title,
				}))}
				onToggle={section.set}
				title={group.title}
			>
				{link}
			</NavFlyout>
			{section.inTree(inGroup) ? (
				<ul className="rail-tree pb-1.5" {...section.tree}>
					{group.items.map((item) => {
						const current = item.href === activeHref;
						const count = waitingAt(item.href);
						return (
							<li
								className="relative"
								key={item.href}
								style={{ "--d": 1 } as CSSProperties}
							>
								<IntentLink
									aria-current={current ? "page" : undefined}
									className={cn(
										"rail-row h-8 text-sm transition-colors",
										FOCUS,
										current
											? "font-semibold text-foreground"
											: "text-muted-foreground hover:text-foreground"
									)}
									data-current={current || undefined}
									href={item.href}
									style={order(index + 1)}
									title={item.title}
								>
									<span className={ICON_BOX} />
									<span className="rail-label rail-tree-label">
										{item.title}
									</span>
									<Waiting className="rail-label ml-2" count={count} />
									<span aria-hidden="true" className="rail-tree-mark" />
								</IntentLink>
								<span aria-hidden="true" className="rail-guide" />
							</li>
						);
					})}
				</ul>
			) : null}
		</li>
	);
}
