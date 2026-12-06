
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

type PartnerAuthResult =
  | {
      authorized: true;
      userId: string;
    }
  | {
      authorized: false;
      reason: "INVALID_KEY" | "VIP_REQUIRED";
    };

async function authenticatePartner(
  request: NextRequest
): Promise<PartnerAuthResult> {
  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return {
      authorized: false,
      reason: "INVALID_KEY",
    };
  }

  const apiKey = authorization.slice("Bearer ".length).trim();

  if (!apiKey || apiKey.length > 256) {
    return {
      authorized: false,
      reason: "INVALID_KEY",
    };
  }

  const apiKeyHash = createHash("sha256")
    .update(apiKey)
    .digest("hex");

  const { data: partner, error: partnerError } =
    await supabaseAdmin
      .from("api_partners")
      .select("id,user_id")
      .eq("api_key_hash", apiKeyHash)
      .eq("active", true)
      .maybeSingle();

  if (partnerError) {
    console.error(
      "[PARTNER API] Error validando API key:",
      partnerError.code
    );

    throw new Error("No se pudo validar la clave API.");
  }

  if (!partner?.id || !partner.user_id) {
    return {
      authorized: false,
      reason: "INVALID_KEY",
    };
  }

  const { data: profile, error: profileError } =
    await supabaseAdmin
      .from("profiles")
      .select("id,vip_source,vip_expires_at")
      .eq("id", partner.user_id)
      .maybeSingle();

  if (profileError) {
    console.error(
      "[PARTNER API] Error consultando VIP:",
      profileError.code
    );

    throw new Error("No se pudo verificar la membresía VIP.");
  }

  const expiration = profile?.vip_expires_at
    ? new Date(profile.vip_expires_at).getTime()
    : 0;

  const vipIsActive =
    profile?.vip_source === "purchase" &&
    Number.isFinite(expiration) &&
    expiration > Date.now();

  if (!vipIsActive) {
    return {
      authorized: false,
      reason: "VIP_REQUIRED",
    };
  }

  return {
    authorized: true,
    userId: partner.user_id,
  };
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

    // Publicar únicamente ofertas con precio VIP configurado.
    offers: product.offers
      .filter(
        (offer) =>
          offer.published &&
          typeof offer.vipPrice === "number" &&
          Number.isFinite(offer.vipPrice) &&
          offer.vipPrice >= 0
      )
      .map((offer) => ({
        id: offer.id,
        name: offer.name,
        displayName: offer.displayName,
        price: Number(offer.vipPrice!.toFixed(4)),
        currency: "USD",
        published: true,
        priceType: "vip",
      })),
  };
}

export async function GET(request: NextRequest) {
  try {
    const authentication = await authenticatePartner(request);

    // CORREGIDO: comprobar que existe "reason" antes de utilizarlo.
    if ("reason" in authentication) {
      if (authentication.reason === "VIP_REQUIRED") {
        return NextResponse.json(
          {
            success: false,
            error:
              "Necesitas una membresía VIP comprada y vigente para utilizar STORE GAMING Partner API.",
            code: "VIP_REQUIRED",
          },
          {
            status: 403,
            headers: NO_CACHE_HEADERS,
          }
        );
      }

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

        membership: {
          required: "VIP",
          verified: true,
        },

        pricing: {
          type: "vip",
          currency: "USD",
        },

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
            loaded: false,
            reason: "VIP_PRICE_NOT_CONFIGURED",
            currency: "USD",
          },
        },

        notice:
          "Catálogo comercial de STORE GAMING para socios VIP. Todos los precios publicados son precios VIP configurados. Las ofertas sin precio VIP no se muestran. La disponibilidad final se confirma al procesar cada compra.",
      },
      {
        status: 200,
        headers: NO_CACHE_HEADERS,
      }
    );
  } catch (error) {
    console.error(
      "[PARTNER API] Error consultando catálogo:",
      error instanceof Error ? error.message : error
    );

    return NextResponse.json(
      {
        success: false,
        error: "No se pudo consultar el catálogo de ofertas.",
        code: "CATALOG_ERROR",
      },
      {
        status: 500,
        headers: NO_CACHE_HEADERS,
      }
    );
  }
}
