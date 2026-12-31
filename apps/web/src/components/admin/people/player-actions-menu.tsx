"use client";

import type { AdminUserDetail } from "@hype/contracts/admin";
import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowRightLeftIcon,
	BanIcon,
	ChevronDownIcon,
	CircleOffIcon,
	LogOutIcon,
	ShieldCheckIcon,
	ShieldIcon,
	TrophyIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";

import type { PlayerAction } from "./player-actions";

type MenuAction = Exclude<PlayerAction, "grant-plus">;

interface MenuItem {
	destructive?: boolean;
	icon: ReactNode;
	label: string;
}

function itemsOf(data: AdminUserDetail): Record<MenuAction, MenuItem> {
	const { staff, user } = data;
	return {
		balance: { icon: <CreditsIcon />, label: "Adjust balance" },
		ban: { destructive: true, icon: <BanIcon />, label: "Ban" },
		"end-plus": {
			destructive: true,
			icon: <CircleOffIcon />,
			label: "End Titan+",
		},
		move: {
			destructive: true,
			icon: <ArrowRightLeftIcon />,
			label: "Move to another account",
		},
		role: {
			icon: <ShieldIcon />,
			label: staff || user.role !== "user" ? "Edit role" : "Make staff",
		},
		season: {
			icon: <TrophyIcon />,
			label: user.seasonExcluded
				? "Put back in seasons"
				: "Leave out of seasons",
		},
		"sign-out": {
			destructive: true,
			icon: <LogOutIcon />,
			label: "Sign out everywhere",
		},
		unban: { icon: <ShieldCheckIcon />, label: "Unban" },
	};
}

/**
 * Every action with consequences, in one place (#1702): a menu on a computer,
 * a bottom drawer on a phone. Nothing for staff without any of them.
 */
export function PlayerActionsMenu({
	actions,
	data,
	onAction,
}: {
	actions: readonly PlayerAction[];
	data: AdminUserDetail;
	onAction: (action: PlayerAction) => void;
}) {
	const phone = useIsMobile();
	const [drawer, setDrawer] = useState(false);
	const ids = actions.filter((id) => id !== "grant-plus");
	if (ids.length === 0) {
		return null;
	}
	const items = itemsOf(data);
	if (phone) {
		return (
			<>
				<Button onClick={() => setDrawer(true)} variant="outline">
					Actions
					<ChevronDownIcon />
				</Button>
				<BottomSheet onOpenChange={setDrawer} open={drawer} title="Actions">
					<SheetBody className="px-2 pb-4">
						<ul className="space-y-1">
							{ids.map((id) => (
								<li key={id}>
									<button
										className={cn(
											"flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left font-medium active:bg-muted [&_svg]:size-5",
											items[id].destructive ? "text-destructive" : null
										)}
										onClick={() => {
											setDrawer(false);
											onAction(id);
										}}
										type="button"
									>
										{items[id].icon}
										{items[id].label}
									</button>
								</li>
							))}
						</ul>
					</SheetBody>
				</BottomSheet>
			</>
		);
	}
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="outline" />}>
				Actions
				<ChevronDownIcon />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-60" phoneTitle="Actions">
				{ids.map((id) => (
					<DropdownMenuItem
						key={id}
						onClick={() => onAction(id)}
						variant={items[id].destructive ? "destructive" : "default"}
					>
						{items[id].icon}
						{items[id].label}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
