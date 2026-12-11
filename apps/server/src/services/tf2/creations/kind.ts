// What the server needs to know about one creation kind on top of its shared
// contract: where each browse filter looks in the payload, and any check the
// schema alone cannot make (the loadout item catalogue).

import type { Issue } from "@hype/contracts/tf2-creations/common";
import type {
	ContractSchemas,
	CreationContract,
	CreationTypes,
} from "@hype/contracts/tf2-creations/creation";
import type { z } from "zod";

export type FilterKey<Contract extends CreationContract> = Exclude<
	keyof z.output<Contract["browseFilters"]>,
	"sort"
>;

export interface CreationKindConfig<Contract extends CreationContract> {
	/** Async checks beyond the schema; issue paths are relative to the payload. */
	check?: (payload: CreationTypes<Contract>["Payload"]) => Promise<Issue[]>;
	contract: ContractSchemas<Contract>;
	/** Document path each browse filter matches, such as "payload.class". */
	filterPaths: Readonly<Record<FilterKey<Contract>, string>>;
}
