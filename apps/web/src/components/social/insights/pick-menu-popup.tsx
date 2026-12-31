"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import type { ReactElement } from "react";

/** The PickMenu's list on a computer, open as it loads (LazyMenu). */
export function PickMenuPopup({
	align,
	onChange,
	options,
	title,
	trigger,
	value,
}: {
	align: "start" | "end";
	onChange: (next: string) => void;
	options: { label: string; value: string }[];
	title: string;
	trigger: ReactElement;
	value: string;
}) {
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger render={trigger} />
			<DropdownMenuContent align={align} className="w-48 rounded-xl p-1.5">
				<DropdownMenuGroup>
					<DropdownMenuLabel className="px-2.5">{title}</DropdownMenuLabel>
					<DropdownMenuRadioGroup onValueChange={onChange} value={value}>
						{options.map((option) => (
							<DropdownMenuRadioItem
								closeOnClick
								key={option.value}
								value={option.value}
							>
								{option.label}
							</DropdownMenuRadioItem>
						))}
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
