
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "../../../../../lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const NO_CACHE = {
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
      "[PARTNER ORDERS] Error validando API key:",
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
      "[PARTNER ORDERS] Error consultando VIP:",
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

function authorizationError(reason: "INVALID_KEY" | "VIP_REQUIRED") {
  if (reason === "VIP_REQUIRED") {
    return NextResponse.json(
      {
        success: false,
        error:
          "Necesitas una membresía VIP comprada y vigente para utilizar STORE GAMING Partner API.",
        code: "VIP_REQUIRED",
      },
      {
        status: 403,
        headers: NO_CACHE,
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
      headers: NO_CACHE,
    }
  );
}

// GET: comprobar el endpoint de pedidos.
// También requiere API Key válida y VIP activo.
export async function GET(request: NextRequest) {
  try {
    const authentication = await authenticatePartner(request);

    if ("reason" in authentication) {
      return authorizationError(authentication.reason);
    }

    return NextResponse.json(
      {
        success: true,
        service: "STORE GAMING Partner API",
        endpoint: "orders",
        version: "v1",
        status: "sandbox",
        membership: {
          required: "VIP",
          verified: true,
        },
        message:
          "Orders endpoint is ready for sandbox testing.",
        notice:
          "Este endpoint todavía no realiza compras reales.",
      },
      {
        status: 200,
        headers: NO_CACHE,
      }
    );
  } catch (error) {
    console.error(
      "[PARTNER ORDERS] Error GET:",
      error instanceof Error ? error.message : error
    );

    return NextResponse.json(
      {
        success: false,
        error: "No se pudo consultar el endpoint de pedidos.",
        code: "ORDERS_ERROR",
      },
      {
        status: 500,
        headers: NO_CACHE,
      }
    );
  }
}

// POST: recibir solicitudes de pedidos en modo sandbox.
// No realiza compras ni descuenta saldo.
export async function POST(request: NextRequest) {
  try {
    const authentication = await authenticatePartner(request);

    if ("reason" in authentication) {
      return authorizationError(authentication.reason);
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid JSON",
          code: "INVALID_JSON",
        },
        {
          status: 400,
          headers: NO_CACHE,
        }
      );
    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid request body",
          code: "INVALID_BODY",
        },
        {
          status: 400,
          headers: NO_CACHE,
        }
      );
    }

    const order = body as Record<string, unknown>;

    if (
      order.service !== undefined &&
      typeof order.service !== "string"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "The service field must be a string.",
          code: "INVALID_SERVICE",
        },
        {
          status: 400,
          headers: NO_CACHE,
        }
      );
    }

    if (
      order.offer_id !== undefined &&
      typeof order.offer_id !== "string"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "The offer_id field must be a string.",
          code: "INVALID_OFFER_ID",
        },
        {
          status: 400,
          headers: NO_CACHE,
        }
      );
    }

    return NextResponse.json(
      {
        success: true,
        service: "STORE GAMING Partner API",
        endpoint: "orders",
        version: "v1",
        status: "sandbox",

        membership: {
          required: "VIP",
          verified: true,
        },

        message:
          "Request received. No purchase was made.",

        received: {
          service: order.service ?? null,
          offer_id: order.offer_id ?? null,
        },

        notice:
          "Solicitud recibida en modo sandbox. No se realizó ninguna compra ni se descontó saldo.",
      },
      {
        status: 200,
        headers: NO_CACHE,
      }
    );
  } catch (error) {
    console.error(
      "[PARTNER ORDERS] Error POST:",
      error instanceof Error ? error.message : error
    );

    return NextResponse.json(
      {
        success: false,
        error: "No se pudo procesar la solicitud de pedido.",
        code: "ORDERS_ERROR",
      },
      {
        status: 500,
        headers: NO_CACHE,
      }
    );
  }
}
