"use client";

import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";

import { DownloadStatus, fileClick } from "@/components/core/file-download";

import { searchOf } from "./history-filters";
import { useHistoryRows } from "./history-rows-context";

/** The file of the rows on screen; null while the dates are the wrong way. */
function useLedgerFile() {
	const { filters, invalidRange, scope } = useHistoryRows();
	// The server makes the file, so it does not end with this page (#1721).
	return invalidRange
		? null
		: { href: `${scope.api}/csv${searchOf(filters)}`, label: "the CSV file" };
}

/**
 * "Download CSV" in the header of a currency ledger. The item ledger has no
 * file, so its page leaves this code out.
 */
export function LedgerCsvButton() {
	const file = useLedgerFile();
	return file ? (
		<Button
			nativeButton={false}
			onClick={fileClick(file)}
			render={<a download href={file.href} />}
			variant="outline"
		>
			<DownloadIcon />
			Download CSV
		</Button>
	) : (
		<Button disabled variant="outline">
			<DownloadIcon />
			Download CSV
		</Button>
	);
}

/** How far the download is, under the header. */
export function LedgerCsvStatus() {
	const file = useLedgerFile();
	return file ? (
		<DownloadStatus
			className="mb-4 md:max-w-md"
			file={file}
			waitingText="Reading the entries"
		/>
	) : null;
}
