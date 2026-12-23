/**
 * Customise mode of the sidebar (issues #569, #849): every item of the sidebar
 * and the account menu in the list titan.tf uses (packages/site place-list.tsx).
 * Drag a row, or use the arrow keys on its grip, to put it anywhere in either
 * menu; the eye hides or shows it; Reset goes back to the default. Every
 * change is saved at once. Settings and the open page always show.
 */

import { isDefaultPlaces, movePlace } from "@hype/contracts/nav-places";
import { PlaceList } from "@hype/site/components/site/place-list";
import { Button } from "@hype/ui/components/button";
import { CheckIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import {
	resetNavLayout,
	saveNavLayout,
	setCustomising,
	useNavLayout,
} from "../lib/nav-layout-store";
import { hideItem, NAV_RULES } from "../lib/nav-places";
import { useAccount } from "../lib/queries";
import { useNavPlaces } from "../lib/use-nav-places";

const SIDEBAR = { id: "main", title: "Sidebar" };
const ACCOUNT_MENU = { id: "menu", title: "Account menu" };

export function SidebarCustomise({ current }: { current: string }) {
	const layout = useNavLayout();
	const nav = useNavPlaces(current);
	// Signed out there is no account menu, only Sign in and the gear.
	const signedIn = Boolean(useAccount().data);
	const box = useRef<HTMLElement>(null);

	// Focus moves into the list (the menu or button that opened this is gone
	// or behind the dimmed page), and Esc is Done.
	useEffect(() => {
		box.current
			?.querySelector<HTMLElement>("[data-grip]")
			?.focus({ preventScroll: true });
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (event.key === "Escape" && !event.defaultPrevented) {
				setCustomising(false);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	return (
		<section
			aria-labelledby="customise-sidebar"
			className="flex min-h-0 flex-1 flex-col px-3"
			ref={box}
		>
			<div
				className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
				data-row-scroll=""
			>
				<PlaceList
					fits={() => true}
					headings={signedIn ? [SIDEBAR, ACCOUNT_MENU] : [SIDEBAR]}
					here={nav.here}
					itemOf={(id) => {
						const item = nav.itemOf(id);
						return item && { icon: item.icon, title: item.label };
					}}
					locked={nav.locked}
					onHide={(id, hidden) => {
						const next = hideItem(layout, nav, id, hidden);
						if (next && next !== layout) {
							saveNavLayout(next);
						}
					}}
					onMove={(id, to) => {
						const next = movePlace(layout, NAV_RULES, { ...to, id });
						if (next && next !== layout) {
							saveNavLayout(next);
						}
					}}
					places={nav.places}
				/>
			</div>
			<div className="mt-3 shrink-0 space-y-2.5 rounded-2xl bg-card p-3">
				<div>
					<h2 className="font-semibold text-sm" id="customise-sidebar">
						Customise sidebar
					</h2>
					<p className="mt-1 text-muted-foreground text-xs leading-snug">
						{signedIn
							? "Drag a row anywhere, also into the account menu. Use the eye to hide what you do not need."
							: "Drag to reorder. Use the eye to hide what you do not need."}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<Button
						className="rounded-full px-3.5"
						disabled={isDefaultPlaces(layout, NAV_RULES)}
						onClick={resetNavLayout}
						size="sm"
						variant="secondary"
					>
						Reset
					</Button>
					<Button
						className="rounded-full bg-brand px-3.5 text-brand-foreground hover:bg-brand/90 has-data-[icon=inline-start]:pl-3.5"
						onClick={() => setCustomising(false)}
						size="sm"
					>
						<CheckIcon data-icon="inline-start" />
						Done
					</Button>
				</div>
			</div>
		</section>
	);
}
