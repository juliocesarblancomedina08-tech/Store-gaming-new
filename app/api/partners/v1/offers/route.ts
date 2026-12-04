
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "../../../../../lib/supabaseAdmin";
import { getPublishedCatalog } from "../../../../../lib/store-gaming-catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, private, max-age=0",
  Pragma: "no-cache",
};

const ROBLOX_GLOBAL_MARGIN = 0.25;

type SupplierOffer = {
  card_id?: unknown;
  name?: unknown;
  price_usd?: unknown;
  stock?: unknown;
};

type SupplierResponse = {
  ok?: unknown;
  category_id?: unknown;
  offers?: unknown;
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

function normalizeProduct(
  product:
    | ReturnType<typeof getPublishedCatalog>["topups"][number]
    | ReturnType<typeof getPublishedCatalog>["giftCards"][number]
) {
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

async function getRobloxGlobalOffers() {
  const baseUrl = (
    process.env.FAZERCARDS_API_URL ||
    "https://api.fzr.cards/api/v2"
  ).replace(/\/+$/, "");

  const apiKey = process.env.FAZERCARDS_API_KEY;

  if (!apiKey) {
    console.error(
      "[PARTNER API] Falta FAZERCARDS_API_KEY."
    );

    return null;
  }

  try {
    const response = await fetch(
      `${baseUrl}/giftcards/cards?category_id=roblox_global`,
      {
        method: "GET",
        headers: {
          "X-API-Key": apiKey,
          Accept: "application/json",
          "User-Agent": "STORE-GAMING/1.0",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!response.ok) {
      console.error(
        "[PARTNER API] FazerCards respondió:",
        response.status
      );

      return null;
    }

    const data = (await response.json()) as SupplierResponse;

    if (
      data.ok !== true ||
      !Array.isArray(data.offers)
    ) {
      console.error(
        "[PARTNER API] Respuesta de Roblox Global inválida."
      );

      return null;
    }

    return data.offers
      .filter((item): item is SupplierOffer => {
        if (typeof item !== "object" || item === null) {
          return false;
        }

        const offer = item as SupplierOffer;
        const supplierPrice = Number(offer.price_usd);

        return (
          typeof offer.card_id === "string" &&
          typeof offer.name === "string" &&
          Number.isFinite(supplierPrice) &&
          supplierPrice >= 0
        );
      })
      .map((item) => {
        const supplierPrice = Number(item.price_usd);
        const retailPrice =
          supplierPrice + ROBLOX_GLOBAL_MARGIN;

        // El identificador público es propio de STORE GAMING.
        // No se devuelve directamente el identificador del proveedor.
        const publicId = `roblox-global-${item.card_id}`;

        return {
          id: publicId,
          name: item.name as string,
          displayName: item.name as string,
          price: Number(retailPrice.toFixed(4)),
          currency: "USD" as const,
          published: true,
        };
      });
  } catch (error) {
    console.error(
      "[PARTNER API] No se pudieron cargar las ofertas de Roblox Global:",
      error instanceof Error ? error.message : error
    );

    return null;
  }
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

    let robloxOffersLoaded = false;

    const shouldLoadRoblox =
      !serviceFilter || serviceFilter === "roblox-global";

    if (shouldLoadRoblox) {
      const robloxOffers = await getRobloxGlobalOffers();

      if (robloxOffers !== null) {
        giftCards = giftCards.map((product) => {
          if (product.id !== "roblox-global") {
            return product;
          }

          robloxOffersLoaded = true;

          return {
            ...product,
            dynamic: true,
            offers: robloxOffers,
          };
        });
      }
    }

    let services = [...topups, ...giftCards];

    if (serviceFilter) {
      services = services.filter(
        (item) => item.id.toLowerCase() === serviceFilter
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
        services,

        dynamicSources: {
          robloxGlobal: {
            loaded: robloxOffersLoaded,
            margin: ROBLOX_GLOBAL_MARGIN,
            currency: "USD",
          },
        },

        notice:
          "Catálogo comercial de STORE GAMING. Los precios dinámicos se calculan con los márgenes comerciales configurados. La disponibilidad final se confirma al procesar cada compra.",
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
