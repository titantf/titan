"use client";

import { usePathname } from "next/navigation";

import { ContractsMerchant } from "@/components/merchants/merchants";

import {
	type ContractsTab,
	isHandlerInLayout,
	isHandlerInPage,
} from "./hub-tabs";

/**
 * The Handler above the tabs of Contracts (#1602). On the board's tabs he
 * stands in the banner of the open tab instead (#1667), the Guild tab shows
 * the guild there, and on a bare /contracts the page draws him.
 */
export function TabsMerchant() {
	return isHandlerInLayout(usePathname()) ? <ContractsMerchant /> : null;
}

/**
 * The Handler above the tab a bare /contracts opened. The address becomes the
 * tab's own a moment later, and in that same step the layout's Handler takes
 * his place: without this one he pushed the whole page down.
 */
export function SavedTabMerchant({ tab }: { tab: ContractsTab }) {
	return isHandlerInPage(usePathname(), tab) ? <ContractsMerchant /> : null;
}
