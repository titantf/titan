// Requests and query keys of the staff Items manager and Item Editor
// (/api/inventory/admin/items*).
import type { StaffItemFieldKey } from "@hype/contracts/staff-item-registry";
import type {
	StaffItemBulkInput,
	StaffItemBulkResult,
	StaffItemConfirmDetails,
	StaffItemDetail,
	StaffItemDraft,
	StaffItemRecord,
	StaffItemSaveInput,
	StaffItemSaveResult,
	StaffItemsMeta,
	StaffSubmissionPick,
} from "@hype/contracts/staff-items";

import { ApiError, api } from "@/lib/api-client";

export const ITEMS_API = "/api/inventory/admin/items";
export const ITEMS_KEY = ["admin", "items"] as const;
export const itemKey = (id: string) => [...ITEMS_KEY, "detail", id] as const;
export const META_KEY = [...ITEMS_KEY, "meta"] as const;

export const fetchItemsMeta = () =>
	api.get<StaffItemsMeta>(`${ITEMS_API}/meta`);

export const fetchItem = (id: string) =>
	api.get<StaffItemDetail>(`${ITEMS_API}/${id}`);

export const fetchSubmissions = (q: string) =>
	api.get<{ items: StaffSubmissionPick[] }>(`${ITEMS_API}/submissions`, {
		q: q || undefined,
	});

export const fetchDraft = (submissionId: string) =>
	api.post<StaffItemDraft>(`${ITEMS_API}/from-submission/${submissionId}`);

/** Create (no id) or edit. Each call is one attempt with its own Idempotency-Key. */
export const saveItem = (id: string | null, body: StaffItemSaveInput) =>
	id
		? api.patch<StaffItemSaveResult>(`${ITEMS_API}/${id}`, body)
		: api.post<StaffItemSaveResult>(ITEMS_API, body);

export const retireItem = (id: string, reason: string) =>
	api.post<{ item: StaffItemRecord }>(`${ITEMS_API}/${id}/retire`, { reason });

export const restoreItem = (id: string, reason: string) =>
	api.post<{ item: StaffItemRecord }>(`${ITEMS_API}/${id}/restore`, { reason });

export const duplicateItem = (id: string) =>
	api.post<{ item: StaffItemRecord }>(`${ITEMS_API}/${id}/duplicate`);

export const revertChange = (
	id: string,
	changeId: string,
	body: { confirmFree?: boolean; confirmOwned?: boolean; reason: string }
) =>
	api.post<StaffItemSaveResult>(
		`${ITEMS_API}/${id}/changes/${changeId}/revert`,
		body
	);

export const bulkItems = (body: StaffItemBulkInput) =>
	api.post<StaffItemBulkResult>(`${ITEMS_API}/bulk`, body);

/** Codes of the 409 answers that ask staff to confirm. */
export const CONFIRM_CODES = ["ITEM_CONFIRM_FREE", "ITEM_CONFIRM_OWNED"];

/** The fields and counts of a "confirm first" answer, or null. */
export function confirmationOf(
	error: unknown
): (StaffItemConfirmDetails & { code: string; message: string }) | null {
	if (!(error instanceof ApiError && CONFIRM_CODES.includes(error.code))) {
		return null;
	}
	const details = (error.details ?? {}) as StaffItemConfirmDetails;
	return { ...details, code: error.code, message: error.message };
}

/** The fields a 403 ITEM_FIELD_FORBIDDEN names. */
export function forbiddenFields(error: unknown): StaffItemFieldKey[] {
	if (error instanceof ApiError && error.code === "ITEM_FIELD_FORBIDDEN") {
		const details = error.details as
			| { fields?: StaffItemFieldKey[] }
			| undefined;
		return details?.fields ?? [];
	}
	return [];
}
