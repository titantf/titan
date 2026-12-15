/**
 * The sidebar's page list (issue #569): in the player's order with hidden
 * items left out, and a right-click menu per item (Hide, Move up, Move down,
 * Customise sidebar). Customise mode itself is sidebar-customise.tsx.
 */
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

import { navMenuItems } from "../lib/element-menus";
import { moveBy, sectionItems, setHidden } from "../lib/nav-layout";
import {
	saveNavLayout,
	setCustomising,
	sidebarDefaults,
	useCustomising,
	useNavLayout,
} from "../lib/nav-layout-store";
import { menuKeys, useContextMenu } from "./context-menu";
import { SidebarCustomise } from "./sidebar-customise";

export interface NavItem {
	icon: LucideIcon;
	id: string;
	label: string;
}

export function SidebarNav({
	current,
	items,
	onGo,
}: {
	current: string;
	items: readonly NavItem[];
	onGo: (id: string) => void;
}) {
	const layout = useNavLayout();
	const customising = useCustomising();
	const menuFor = useContextMenu();
	if (customising) {
		return <SidebarCustomise current={current} items={items} />;
	}

	const defaults = sidebarDefaults(items.map((item) => item.id));
	const byId = new Map(items.map((item) => [item.id, item]));
	const shown = sectionItems(defaults, layout, current).filter(
		(item) => !item.hidden
	);
	const move = (id: string, delta: -1 | 1) => {
		const next = moveBy(layout, defaults, id, delta, current);
		if (next && next !== layout) {
			saveNavLayout(next);
		}
	};

	return (
		<nav
			aria-label="Pages"
			className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3"
		>
			{shown.map((item, at) => {
				const nav = byId.get(item.id);
				if (!nav) {
					return null;
				}
				const menuItems = () =>
					navMenuItems(
						{ at, count: shown.length, locked: item.locked },
						{
							customise: () => setCustomising(true),
							hide: () =>
								saveNavLayout(
									setHidden(layout, defaults, item.id, true, current)
								),
							move: (delta) => move(item.id, delta),
						}
					);
				return (
					<button
						aria-current={current === item.id ? "page" : undefined}
						className={cn(
							"ln-nav-row flex h-10 min-w-0 shrink-0 items-center gap-3 rounded-full px-4 text-left text-[15px] transition-colors",
							current === item.id
								? "bg-foreground/[0.06] font-semibold text-foreground"
								: "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
						)}
						key={item.id}
						onClick={() => onGo(item.id)}
						onContextMenu={menuFor(menuItems, nav.label)}
						onKeyDown={menuKeys(menuItems)}
						type="button"
					>
						<nav.icon className="size-[18px] shrink-0" />
						<span className="truncate">{nav.label}</span>
					</button>
				);
			})}
		</nav>
	);
}
