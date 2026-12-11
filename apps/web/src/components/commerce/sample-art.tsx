"use client";

import type { ReactNode } from "react";

import { SKULLET_BLOCK, useIsSample } from "@/components/site/skullet";

/**
 * An item picture, or inside a skeleton's sample an empty box of `className`
 * (the picture's own size) that Skullet draws as one block: a sample loads
 * no picture.
 */
export function PictureOrBlock({
	children,
	className,
}: {
	children: ReactNode;
	className: string;
}) {
	const sample = useIsSample();
	if (sample) {
		return <div className={className} {...SKULLET_BLOCK} />;
	}
	return children;
}
