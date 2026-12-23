"use client";

import { useSidebar } from "@hype/ui/components/sidebar/provider";
import { cn } from "@hype/ui/lib/utils";
import { MenuIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
	PHONE_BAR_ITEM,
	PhoneBar,
	PhoneBarFace,
	PhoneBarIcon,
} from "@/components/site/phone-bar";
import {
	activeAdminSection,
	adminBar,
	moreSheetSections,
	sectionHref,
	waitingIn,
} from "@/config/admin-nav-bar";
import { consoleName } from "@/config/console-name";
import { useFlags } from "@/hooks/use-flags";

import { useStaffQueues } from "./admin-sidebar";

/** The dot on a slot's icon while work waits in the section. */
function WaitingDot({ active }: { active: boolean }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"absolute -top-0.5 -right-1 size-2 rounded-full bg-warning ring-2",
				active ? "ring-background" : "ring-muted"
			)}
		/>
	);
}

/** The slot's name for screen readers: the bar shows icons only. */
function slotName(title: string, waiting: number): string {
	return waiting > 0 ? `${title}, ${waiting} waiting` : title;
}

/**
 * The staff console's phone bar (below `md`), in place of the sidebar: one
 * slot per main section of the sidebar and Menu for the rest
 * (config/admin-nav-bar.ts), icons only, each named for screen readers. The
 * section of the open page is lit, sub-pages included. Menu opens the site's phone
 * drawer with every staff page (admin-drawer.tsx, mounted by AdminSidebar).
 * The pill, the slots and their icons are the site's phone bar
 * (components/site/phone-bar.tsx), so the two can't drift apart; the console
 * does not mount the site's own bar. Its height is the bottom padding
 * of <main> in app/(admin)/admin/layout.tsx.
 */
export function AdminBottomTabs({ role }: { role: string }) {
	const pathname = usePathname();
	const { openMobile, setOpenMobile } = useSidebar();
	const { data: queues } = useStaffQueues();
	const flags = useFlags();
	const bar = adminBar(role, flags);
	const sheet = moreSheetSections(bar);
	const active = openMobile
		? null
		: activeAdminSection(pathname, [...bar.tabs, ...bar.more]);
	const menuActive =
		openMobile || bar.more.some((section) => section.title === active);

	if (bar.tabs.length === 0) {
		return null;
	}

	const menuWaiting = waitingIn(bar.more, queues);

	return (
		<PhoneBar label={consoleName(role)}>
			{bar.tabs.map((section) => {
				const isActive = section.title === active;
				const waiting = waitingIn([section], queues);
				return (
					<Link
						aria-current={isActive ? "page" : undefined}
						aria-label={slotName(section.title, waiting)}
						className={PHONE_BAR_ITEM}
						href={sectionHref(section)}
						key={section.title}
					>
						<PhoneBarFace active={isActive}>
							<PhoneBarIcon active={isActive} icon={section.icon} />
							{waiting > 0 ? <WaitingDot active={isActive} /> : null}
						</PhoneBarFace>
					</Link>
				);
			})}
			{sheet.length > 0 ? (
				<button
					aria-expanded={openMobile}
					aria-haspopup="dialog"
					aria-label={slotName("Menu", menuWaiting)}
					className={PHONE_BAR_ITEM}
					onClick={() => setOpenMobile(true)}
					type="button"
				>
					<PhoneBarFace active={menuActive}>
						<PhoneBarIcon active={menuActive} icon={MenuIcon} />
						{menuWaiting > 0 ? <WaitingDot active={menuActive} /> : null}
					</PhoneBarFace>
				</button>
			) : null}
		</PhoneBar>
	);
}
