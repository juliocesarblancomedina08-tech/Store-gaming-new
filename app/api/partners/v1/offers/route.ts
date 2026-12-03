
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "../../../../../lib/supabaseAdmin";
import { getPublishedCatalog } from "../../../../../lib/store-gaming-catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, private, max-age=0",
  Pragma: "no-cache",
};

async function authenticatePartner(request: NextRequest) {
  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }

  const apiKey = authorization.slice("Bearer ".length).trim();

  if (!apiKey || apiKey.length > 256) {
    return false;
  }

  const apiKeyHash = createHash("sha256")
    .update(apiKey)
    .digest("hex");

  const { data, error } = await supabaseAdmin
    .from("api_partners")
    .select("id")
    .eq("api_key_hash", apiKeyHash)
    .eq("active", true)
    .maybeSingle();

  if (error) {
    console.error("Error autenticando socio API:", error.code);
    throw new Error("No se pudo validar la clave API.");
  }

  return Boolean(data?.id);
}

function normalizeProduct(product: ReturnType<typeof getPublishedCatalog>["topups"][number] | ReturnType<typeof getPublishedCatalog>["giftCards"][number]) {
  return {
    id: product.id,
    name: product.name,
    type: product.type === "topup" ? "game_topup" : "gift_card",
    published: product.published,
    currency: "USD",
    page: product.route,
    ...(product.region ? { region: product.region } : {}),
    dynamic: product.dynamic,
    requiredFields: product.fields.map((field) => ({
      name: field.key,
      label: field.label,
      type: field.type,
      required: field.required,
    })),
    offers: product.offers
      .filter((offer) => offer.published)
      .map((offer) => ({
        id: offer.id,
        name: offer.name,
        displayName: offer.displayName,
        price: Number(offer.price.toFixed(4)),
        currency: "USD",
        published: true,
      })),
  };
}

export async function GET(request: NextRequest) {
  try {
    const authorized = await authenticatePartner(request);

    if (!authorized) {
      return NextResponse.json(
        {
          success: false,
          error: "Clave API ausente, inválida o desactivada.",
          code: "UNAUTHORIZED",
        },
        {
          status: 401,
          headers: NO_CACHE_HEADERS,
        }
      );
    }

    const { searchParams } = new URL(request.url);

    const serviceFilter = searchParams
      .get("service")
      ?.trim()
      .toLowerCase();

    const search = searchParams
      .get("q")
      ?.trim()
      .toLowerCase();

    const catalog = getPublishedCatalog();

    let topups = catalog.topups.map(normalizeProduct);
    let giftCards = catalog.giftCards.map(normalizeProduct);

    let services = [...topups, ...giftCards];

    if (serviceFilter) {
      services = services.filter(
        (item) =>
          item.id.toLowerCase() === serviceFilter
      );
    }

    if (search) {
      services = services
        .map((service) => ({
          ...service,
          offers: service.offers.filter((offer) =>
            `${offer.id} ${offer.name} ${offer.displayName}`
              .toLowerCase()
              .includes(search)
          ),
        }))
        .filter(
          (service) =>
            service.name.toLowerCase().includes(search) ||
            service.id.toLowerCase().includes(search) ||
            service.offers.length > 0
        );
    }

    topups = services.filter(
      (item) => item.type === "game_topup"
    );

    giftCards = services.filter(
      (item) => item.type === "gift_card"
    );

    return NextResponse.json(
      {
        success: true,
        version: "v1",
        currency: "USD",

        count: services.length,

        counts: {
          topups: topups.length,
          giftCards: giftCards.length,
          total: services.length,
        },

        topups,
        giftCards,

        // Se conserva para mantener compatibilidad
        // con integraciones que utilizaban services.
        services,

        notice:
          "Catálogo comercial de STORE GAMING. Los productos dinámicos pueden mostrar sus ofertas cuando se conecte su fuente de precios. La disponibilidad final se confirma al procesar cada compra.",
      },
      {
        status: 200,
        headers: NO_CACHE_HEADERS,
      }
    );
  } catch (error) {
    console.error(
      "Error en API de ofertas para socios:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error: "No se pudo consultar el catálogo de ofertas.",
      },
      {
        status: 500,
        headers: NO_CACHE_HEADERS,
      }
    );
  }
}
