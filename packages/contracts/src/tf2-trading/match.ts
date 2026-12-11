import type { ItemSpec } from "./item-spec";
import { SPEC_ATTRIBUTES } from "./item-spec";

/**
 * The one matcher of the trading domain: does `candidate` satisfy
 * `requirement`? Every attribute the requirement sets must be set to the same
 * value on the candidate; attributes the requirement leaves out accept any
 * value.
 *
 * The candidate is usually a concrete backpack item and the requirement a
 * want, a buy order or a search filter. The server builds its MongoDB queries
 * from the same rule (apps/server/src/services/tf2/trading/items/spec-query.ts).
 */
export function specSatisfies(
	candidate: ItemSpec,
	requirement: ItemSpec
): boolean {
	if (candidate.defindex !== requirement.defindex) {
		return false;
	}
	return SPEC_ATTRIBUTES.every((attribute) => {
		const required = requirement[attribute];
		return required === undefined || candidate[attribute] === required;
	});
}
