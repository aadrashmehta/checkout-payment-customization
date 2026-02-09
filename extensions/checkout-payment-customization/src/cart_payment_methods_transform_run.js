// @ts-check

/**
 * @typedef {import("../generated/api").CartPaymentMethodsTransformRunInput} CartPaymentMethodsTransformRunInput
 * @typedef {import("../generated/api").CartPaymentMethodsTransformRunResult} CartPaymentMethodsTransformRunResult
 */

/**
 * @type {CartPaymentMethodsTransformRunResult}
 */
const NO_CHANGES = {
  operations: [],
};

/**
 * @param {CartPaymentMethodsTransformRunInput} input
 * @returns {CartPaymentMethodsTransformRunResult}
 */
export function cartPaymentMethodsTransformRun(input) {
  const configuration = JSON.parse(
    input?.paymentCustomization?.metafield?.value ?? "{}"
  );

  const hasB2bProduct = (input?.cart?.lines ?? []).some((line) => {
    const metafieldValue =
      line?.merchandise?.product?.metafield?.value ??
      line?.merchandise?.product?.metafield?.jsonValue;

    return isTruthyMetafieldValue(metafieldValue);
  });

  if (!hasB2bProduct) {
    return NO_CHANGES;
  }

  const paymentMethods = input?.paymentMethods ?? [];
  const creditCardMethod = paymentMethods.find((method) =>
    /credit\s*card/i.test(method?.name ?? "")
  );

  if (!creditCardMethod) {
    return NO_CHANGES;
  }

  const operations = paymentMethods
    .filter((method) => method.id !== creditCardMethod.id)
    .map((method) => ({
      paymentMethodHide: {
        paymentMethodId: method.id,
      },
    }));

  return {operations};
};

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isTruthyMetafieldValue(value) {
  if (value === true) {
    return true;
  }

  if (value == null) {
    return false;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") {
      return true;
    }

    try {
      const parsed = JSON.parse(value);
      return isTruthyMetafieldValue(parsed);
    } catch {
      return false;
    }
  }

  return false;
}