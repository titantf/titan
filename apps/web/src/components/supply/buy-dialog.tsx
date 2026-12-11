"use client";

import dynamic from "next/dynamic";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import type { BuyDialogProps } from "./buy-dialog-view";

/* The checkout dialog is a chunk of its own, loaded when an offer is picked. */
const BuyDialogView = dynamic(
	() => import("./buy-dialog-view").then((m) => m.BuyDialogView),
	{ ssr: false }
);

/** The Supply Store's checkout for `offer`; closed while it is null. */
export function BuyDialog(props: BuyDialogProps) {
	const mounted = useOpenedOnce(props.offer !== null);
	return mounted ? <BuyDialogView {...props} /> : null;
}
