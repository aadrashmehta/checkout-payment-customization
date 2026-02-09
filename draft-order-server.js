const http = require("node:http");

const {
  SHOPIFY_SHOP_DOMAIN,
  SHOPIFY_ADMIN_API_TOKEN,
  SHOPIFY_API_VERSION = "2026-01",
  PORT = "3000",
} = process.env;

const DRAFT_ORDER_MUTATION = `
  mutation DraftOrderCreate($input: DraftOrderInput!) {
    draftOrderCreate(input: $input) {
      draftOrder {
        id
        name
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    return sendResponse(res, 204, null);
  }

  if (req.url === "/api/draft-orders" && req.method === "POST") {
    try {
      if (!SHOPIFY_SHOP_DOMAIN || !SHOPIFY_ADMIN_API_TOKEN) {
        return sendResponse(res, 500, {
          error: "Missing SHOPIFY_SHOP_DOMAIN or SHOPIFY_ADMIN_API_TOKEN.",
        });
      }

      const payload = await parseJsonBody(req);
      const draftOrderInput = buildDraftOrderInput(payload);

      if (!draftOrderInput.lineItems.length) {
        return sendResponse(res, 400, {
          error: "Draft order requires at least one line item.",
        });
      }

      const response = await fetch(
        `https://${SHOPIFY_SHOP_DOMAIN}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Shopify-Access-Token": SHOPIFY_ADMIN_API_TOKEN,
          },
          body: JSON.stringify({
            query: DRAFT_ORDER_MUTATION,
            variables: {input: draftOrderInput},
          }),
        }
      );

      const result = await response.json();
      const userErrors = result?.data?.draftOrderCreate?.userErrors ?? [];

      if (!response.ok || userErrors.length) {
        return sendResponse(res, 422, {
          error: "Draft order creation failed.",
          details: userErrors,
        });
      }

      return sendResponse(res, 200, {
        draftOrder: result.data.draftOrderCreate.draftOrder,
      });
    } catch (error) {
      return sendResponse(res, 500, {
        error: "Unexpected error while creating draft order.",
      });
    }
  }

  return sendResponse(res, 404, {error: "Not found"});
});

server.listen(Number(PORT), () => {
  console.log(`Draft order server listening on :${PORT}`);
});

function buildDraftOrderInput(payload) {
  const lineItems = (payload?.cartLines ?? [])
    .filter((line) => line?.merchandiseId && line?.quantity > 0)
    .map((line) => ({
      variantId: line.merchandiseId,
      quantity: line.quantity,
    }));

  const customAttributes = [
    {key: "submitted_for_review", value: "true"},
    {key: "source", value: "checkout-ui-extension"},
  ];

  if (Array.isArray(payload?.discountCodes) && payload.discountCodes.length) {
    customAttributes.push({
      key: "discount_codes",
      value: payload.discountCodes.join(","),
    });
  }

  return {
    lineItems,
    email: payload?.email ?? undefined,
    shippingAddress: sanitizeAddress(payload?.shippingAddress),
    billingAddress: sanitizeAddress(payload?.billingAddress),
    note: payload?.note ?? undefined,
    customAttributes,
  };
}

function sanitizeAddress(address) {
  if (!address) {
    return undefined;
  }

  return {
    address1: address.address1 ?? undefined,
    address2: address.address2 ?? undefined,
    city: address.city ?? undefined,
    company: address.company ?? undefined,
    countryCode: address.countryCode ?? undefined,
    firstName: address.firstName ?? undefined,
    lastName: address.lastName ?? undefined,
    phone: address.phone ?? undefined,
    provinceCode: address.provinceCode ?? undefined,
    zip: address.zip ?? undefined,
  };
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

function sendResponse(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  });
  res.end(body ? JSON.stringify(body) : "");
}
