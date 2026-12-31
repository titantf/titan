// External integration of the commerce package: Polar (every checkout is
// created server-side).
import { ENV } from "../../env.server";
import type { CreatePolarCheckout } from "../../services/commerce/checkout";
import { checkoutReturnUrl } from "../../services/commerce/checkout-return";
import { wrapError } from "../../services/commerce/errors";
import type { GetPolarCheckout } from "../../services/commerce/open-plus-page";
import { polarClient } from "../../services/commerce/polar-client";

// Kept with the Polar client, where the jobs read them too.
export { polarProductIds } from "../../services/commerce/polar-client";

/** Seconds to wait for a checkout: the player waits for a payment page. */
const LOOKUP_TIMEOUT_SECONDS = 5;

/** Read a checkout back from Polar (see services/commerce/open-plus-page). */
export const getPolarCheckout: GetPolarCheckout = async (id) => {
	const checkout = await polarClient().checkouts.get(id, {
		timeout: LOOKUP_TIMEOUT_SECONDS,
	});
	return {
		expiresAt: new Date(checkout.expires_at),
		productId: checkout.product_id,
		status: checkout.status,
		url: checkout.url,
	};
};

/**
 * Create a Polar checkout from server-chosen parameters (see
 * services/commerce/checkout): discount codes and trials off, our return URL.
 */
export const createPolarCheckout: CreatePolarCheckout = async ({
	allowDiscountCodes,
	allowTrial,
	amount,
	externalCustomerId,
	metadata,
	products,
}) => {
	try {
		const checkout = await polarClient().checkouts.create({
			...(amount === undefined ? {} : { amount }),
			allow_discount_codes: allowDiscountCodes,
			allow_trial: allowTrial,
			external_customer_id: externalCustomerId,
			metadata,
			products,
			success_url: checkoutReturnUrl(ENV.POLAR_SUCCESS_URL),
		});
		return { id: checkout.id, url: checkout.url };
	} catch (error) {
		throw wrapError(
			error,
			503,
			"CHECKOUT_FAILED",
			"Could not start the checkout, please try again later"
		);
	}
};
