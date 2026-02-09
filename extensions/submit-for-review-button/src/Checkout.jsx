import '@shopify/ui-extensions/preact';
import {render} from "preact";
import {useEffect, useMemo, useState} from "preact/hooks";

const STOREFRONT_QUERY = `
  query B2bProductCheck($variantIds: [ID!]!) {
    nodes(ids: $variantIds) {
      ... on ProductVariant {
        product {
          metafield(namespace: "custom", key: "b2b_product") {
            value
          }
        }
      }
    }
  }
`;

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const [hasB2bProduct, setHasB2bProduct] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const lines = shopify.lines?.value ?? [];
  const variantIds = useMemo(
    () =>
      lines
        .map((line) => line?.merchandise?.id)
        .filter((id) => Boolean(id)),
    [lines]
  );

  const draftOrderEndpoint =
    shopify?.settings?.draft_order_endpoint?.trim?.() ?? "";
  const successMessage =
    shopify?.settings?.success_message ??
    "Your order was submitted for review. We will contact you after approval.";

  useEffect(() => {
    let isCancelled = false;

    async function checkB2bMetafields() {
      setIsChecking(true);
      setErrorMessage("");

      if (!variantIds.length || !shopify.query) {
        setHasB2bProduct(false);
        setIsChecking(false);
        return;
      }

      try {
        const {data, errors} = await shopify.query(STOREFRONT_QUERY, {
          variables: {variantIds},
        });

        if (isCancelled) {
          return;
        }

        if (errors?.length) {
          setHasB2bProduct(false);
          setErrorMessage("Unable to verify product eligibility.");
          setIsChecking(false);
          return;
        }

        const hasMatch = (data?.nodes ?? []).some((node) =>
          isTruthyMetafieldValue(node?.product?.metafield?.value)
        );

        setHasB2bProduct(Boolean(hasMatch));
        setIsChecking(false);
      } catch (error) {
        if (isCancelled) {
          return;
        }

        setHasB2bProduct(false);
        setErrorMessage("Unable to verify product eligibility.");
        setIsChecking(false);
      }
    }

    checkB2bMetafields();

    return () => {
      isCancelled = true;
    };
  }, [variantIds]);

  useEffect(() => {
    if (!shopify?.buyerJourney?.intercept) {
      return;
    }

    const unsubscribe = shopify.buyerJourney.intercept(({canBlockProgress}) => {
      if (!canBlockProgress) {
        return;
      }

      if (hasB2bProduct && !isSubmitted) {
        return {
          behavior: "block",
          reason: "submit_for_review_required",
          errors: [
            {
              message: "Please submit this order for review to continue.",
            },
          ],
        };
      }

      return {behavior: "allow"};
    });

    return typeof unsubscribe === "function" ? unsubscribe : undefined;
  }, [hasB2bProduct, isSubmitted]);

  if (!hasB2bProduct && !isChecking) {
    return null;
  }

  return (
    <s-banner
      heading="Submit for review"
      tone={isSubmitted ? "success" : "info"}
    >
      <s-stack gap="base">
        {isChecking ? (
          <s-text>Checking if this order requires review...</s-text>
        ) : (
          <s-text>
            This order includes a B2B product and must be reviewed before
            payment is captured.
          </s-text>
        )}
        {errorMessage ? <s-text tone="critical">{errorMessage}</s-text> : null}
        {isSubmitted ? (
          <s-text>{successMessage}</s-text>
        ) : (
          <s-button
            onClick={handleSubmit}
            disabled={isSubmitting || !draftOrderEndpoint}
          >
            {isSubmitting ? "Submitting..." : "Submit for review"}
          </s-button>
        )}
      </s-stack>
    </s-banner>
  );

  async function handleSubmit() {
    if (!draftOrderEndpoint) {
      setErrorMessage("Draft order endpoint is not configured.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage("");

    try {
      const sessionToken = shopify.sessionToken
        ? await shopify.sessionToken.get()
        : null;

      const payload = buildDraftOrderPayload(lines);
      const response = await fetch(draftOrderEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionToken ? {Authorization: `Bearer ${sessionToken}`} : {}),
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Draft order request failed.");
      }

      setIsSubmitted(true);
    } catch (error) {
      setErrorMessage(
        "We couldn't submit this order for review. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }
}

function buildDraftOrderPayload(lines) {
  return {
    cartLines: (lines ?? []).map((line) => ({
      id: line?.id ?? null,
      quantity: line?.quantity ?? 0,
      merchandiseId: line?.merchandise?.id ?? null,
      title: line?.merchandise?.title ?? null,
      price: line?.cost?.amountPerQuantity?.amount ?? null,
      currencyCode: line?.cost?.totalAmount?.currencyCode ?? null,
    })),
    buyerIdentity: shopify?.buyerIdentity?.value ?? null,
    email: shopify?.buyerIdentity?.value?.email ?? null,
    shippingAddress: shopify?.shippingAddress?.value ?? null,
    billingAddress: shopify?.billingAddress?.value ?? null,
    discountCodes: shopify?.discountCodes?.value ?? [],
    note: shopify?.note?.value ?? null,
  };
}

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