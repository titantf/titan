"use client";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import type { ReactNode } from "react";
import { useState } from "react";

/** Icon button that asks for a single text value. */
export function PromptButton({
	label,
	title,
	initial,
	placeholder,
	onSubmit,
	children,
}: {
	label: string;
	title: string;
	initial: string;
	placeholder?: string;
	onSubmit: (value: string) => void;
	children: ReactNode;
}) {
	const [value, setValue] = useState(initial);
	return (
		<AlertDialog onOpenChange={(open) => (open ? setValue(initial) : null)}>
			<AlertDialogTrigger
				render={<Button aria-label={label} size="icon-xs" variant="ghost" />}
			>
				{children}
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
				</AlertDialogHeader>
				<Input
					aria-label={title}
					onChange={(e) => setValue(e.target.value)}
					placeholder={placeholder}
					value={value}
				/>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction onClick={() => onSubmit(value.trim())}>
						Save
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
