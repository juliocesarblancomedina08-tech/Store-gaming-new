
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type JsonObject = Record<string, unknown>;

const FAZER_API_BASE = (
  process.env.FAZERCARDS_API_URL ||
  "https://api.fzr.cards/api/v2"
).replace(/\/+$/, "");

const FAZER_API_KEY = process.env.FAZERCARDS_API_KEY;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY;

const CATEGORY_ID = "roblox_global";
const MARKUP_PER_CARD = 0.25;
const MAX_QUANTITY = 100;

function json(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, private",
    },
  });
}

function isObject(value: unknown): value is JsonObject {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function getText(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return "";
}

function getNumber(value: unknown): number | null {
  if (
    typeof value === "number" &&
    Number.isFinite(value)
  ) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);

    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return null;
}

function findNestedValue(
  payload: unknown,
  keys: string[],
  depth = 0,
): unknown {
  if (!isObject(payload) || depth > 6) {
    return undefined;
  }

  for (const key of keys) {
    const value = payload[key];

    if (
      value !== undefined &&
      value !== null &&
      value !== ""
    ) {
      return value;
    }
  }

  for (const key of [
    "data",
    "order",
    "result",
    "response",
    "payload",
  ]) {
    const nested = payload[key];

    if (isObject(nested)) {
      const found = findNestedValue(
        nested,
        keys,
        depth + 1,
      );

      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function getProviderStatus(payload: unknown): string {
  return getText(
    findNestedValue(payload, ["status", "order_status"]),
  )
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

function getProviderOrderId(payload: unknown): string {
  return getText(
    findNestedValue(payload, [
      "supplier_order_id",
      "order_id",
      "orderId",
      "id",
    ]),
  );
}

function getProviderCodes(payload: unknown): unknown {
  return findNestedValue(payload, [
    "gift_codes",
    "giftCodes",
    "codes",
    "keys",
    "serials",
  ]);
}

function getOffers(payload: unknown): JsonObject[] {
  const candidates: unknown[] = [];

  if (Array.isArray(payload)) {
    candidates.push(payload);
  }

  if (isObject(payload)) {
    candidates.push(
      payload.cards,
      payload.offers,
      payload.results,
      payload.data,
    );

    if (isObject(payload.data)) {
      candidates.push(
        payload.data.cards,
        payload.data.offers,
        payload.data.results,
      );
    }
  }

  for (const candidate of candidates) {
    if (
      Array.isArray(candidate) &&
      candidate.every(isObject)
    ) {
      return candidate;
    }
  }

  return [];
}

function getOfferId(offer: JsonObject): string {
  return getText(
    offer.offer_id ??
      offer.card_id ??
      offer.id,
  );
}

function getOfferName(offer: JsonObject): string {
  return (
    getText(
      offer.name ??
        offer.offer_name ??
        offer.title,
    ) || "Roblox Global"
  );
}

function getOfferPrice(
  offer: JsonObject,
): number | null {
  return getNumber(
    offer.price_usd ??
      offer.price ??
      offer.cost,
  );
}

function getMetadataUsername(
  user: {
    user_metadata?: unknown;
    email?: string;
    id: string;
  },
): string {
  const metadata = isObject(user.user_metadata)
    ? user.user_metadata
    : {};

  return (
    getText(metadata.username) ||
    getText(metadata.full_name) ||
    getText(metadata.name) ||
    getText(user.email) ||
    user.id
  );
}

async function readResponse(
  response: Response,
): Promise<unknown> {
  const responseText = await response.text();

  if (!responseText) {
    return {};
  }

  try {
    return JSON.parse(responseText) as unknown;
  } catch {
    return { raw: responseText };
  }
}

function getRpcErrorMessage(error: unknown): string {
  if (!isObject(error)) {
    return "";
  }

  return [
    getText(error.message),
    getText(error.details),
    getText(error.hint),
  ]
    .filter(Boolean)
    .join(" ");
}

function getDuplicateResponse(
  orderId: string,
  orderStatus: string,
) {
  const status = orderStatus.toUpperCase();

  return json(
    {
      success: status === "COMPLETED",
      duplicate_request: true,
      orderId,
      status,
      pending: [
        "PENDING",
        "PROCESSING",
        "SUPPLIER_PENDING",
      ].includes(status),
      message:
        status === "COMPLETED"
          ? "Esta compra ya fue completada. No se creó otra orden."
          : status === "REFUNDED"
            ? "Esta compra ya fue reembolsada. No se realizó otro cobro."
            : status === "FAILED"
              ? "Esta compra ya fue procesada y marcada como fallida."
              : "Esta solicitud ya existe. No se envió otra compra al proveedor.",
    },
    status === "PENDING" ||
      status === "PROCESSING" ||
      status === "SUPPLIER_PENDING"
      ? 202
      : 200,
  );
}

export async function POST(request: NextRequest) {
  let reservedOrderId: string | null = null;

  try {
    if (
      !SUPABASE_URL ||
      !SUPABASE_SERVICE_ROLE_KEY
    ) {
      return json(
        {
          success: false,
          error: "La base de datos no está configurada.",
        },
        500,
      );
    }

    if (!FAZER_API_KEY) {
      return json(
        {
          success: false,
          error: "Falta configurar FAZERCARDS_API_KEY.",
        },
        500,
      );
    }

    const authorization =
      request.headers.get("authorization") || "";

    const tokenMatch = authorization.match(
      /^Bearer\s+(.+)$/i,
    );

    if (!tokenMatch) {
      return json(
        {
          success: false,
          error: "Debes iniciar sesión para comprar.",
        },
        401,
      );
    }

    const token = tokenMatch[1].trim();

    const supabaseAdmin = createClient(
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    );

    const {
      data: authData,
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);

    if (authError || !authData.user) {
      return json(
        {
          success: false,
          error: "La sesión no es válida. Inicia sesión nuevamente.",
        },
        401,
      );
    }

    const user = authData.user;

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return json(
        {
          success: false,
          error: "El cuerpo de la solicitud no es JSON válido.",
        },
        400,
      );
    }

    if (!isObject(body)) {
      return json(
        {
          success: false,
          error: "Los datos de la compra no son válidos.",
        },
        400,
      );
    }

    const cardId = getText(
      body.card_id ?? body.offer_id,
    );

    const quantityValue = getNumber(body.quantity);
    const quantity = quantityValue ?? 1;

    const idempotencyKey = getText(
      body.idempotency_key,
    );

    if (!cardId) {
      return json(
        {
          success: false,
          error: "Falta seleccionar una tarjeta.",
        },
        400,
      );
    }

    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      return json(
        {
          success: false,
          error: `La cantidad debe estar entre 1 y ${MAX_QUANTITY}.`,
        },
        400,
      );
    }

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        idempotencyKey,
      )
    ) {
      return json(
        {
          success: false,
          error: "La clave de compra no es válida.",
        },
        400,
      );
    }

    /*
     * Consultamos el perfil únicamente para obtener el correo.
     * NO utilizamos este resultado para autorizar el gasto.
     *
     * La comprobación real del saldo se realiza dentro de la
     * RPC, bloqueando la fila del perfil con FOR UPDATE.
     */
    const {
      data: profileData,
      error: profileError,
    } = await supabaseAdmin
      .from("profiles")
      .select("id, email")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error(
        "[STORE GAMING] Error consultando perfil:",
        profileError,
      );

      return json(
        {
          success: false,
          error: "No se pudo consultar tu perfil.",
        },
        500,
      );
    }

    if (!profileData) {
      return json(
        {
          success: false,
          error: "No existe un perfil para esta cuenta.",
        },
        404,
      );
    }

    const email =
      getText(profileData.email) ||
      getText(user.email);

    const username = getMetadataUsername(user);

    if (!email) {
      return json(
        {
          success: false,
          error: "Tu cuenta no tiene un correo disponible.",
        },
        400,
      );
    }

    /*
     * Consultar el catálogo actualizado de FazerCards.
     * Nunca confiar en precios enviados por el cliente.
     */
    const catalogUrl =
      `${FAZER_API_BASE}/giftcards/cards` +
      `?category_id=${encodeURIComponent(CATEGORY_ID)}`;

    let catalogResponse: Response;

    try {
      catalogResponse = await fetch(catalogUrl, {
        method: "GET",
        headers: {
          "X-API-Key": FAZER_API_KEY,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
    } catch (error) {
      console.error(
        "[STORE GAMING] Error conectando con catálogo:",
        error,
      );

      return json(
        {
          success: false,
          error: "No se pudo conectar con FazerCards.",
        },
        502,
      );
    }

    const catalogPayload =
      await readResponse(catalogResponse);

    if (!catalogResponse.ok) {
      console.error(
        "[STORE GAMING] Error de catálogo:",
        catalogResponse.status,
        catalogPayload,
      );

      return json(
        {
          success: false,
          error: "FazerCards no permitió consultar las tarjetas.",
        },
        502,
      );
    }

    const offers = getOffers(catalogPayload);

    const selectedOffer = offers.find(
      (offer) => getOfferId(offer) === cardId,
    );

    if (!selectedOffer) {
      return json(
        {
          success: false,
          error: "La tarjeta seleccionada no está disponible.",
        },
        400,
      );
    }

    const supplierUnitPrice =
      getOfferPrice(selectedOffer);

    if (
      supplierUnitPrice === null ||
      supplierUnitPrice <= 0
    ) {
      console.error(
        "[STORE GAMING] Precio inválido:",
        selectedOffer,
      );

      return json(
        {
          success: false,
          error: "No se pudo verificar el precio de la tarjeta.",
        },
        502,
      );
    }

    const offerName = getOfferName(selectedOffer);

    const retailUnitPrice =
      Math.round(
        (supplierUnitPrice + MARKUP_PER_CARD) * 100,
      ) / 100;

    const retailTotal =
      Math.round(
        retailUnitPrice * quantity * 100,
      ) / 100;

    const supplierTotal =
      Math.round(
        supplierUnitPrice * quantity * 100,
      ) / 100;

    /*
     * OPERACIÓN ATÓMICA:
     *
     * 1. Bloquea el perfil.
     * 2. Comprueba saldo suficiente.
     * 3. Descuenta el total.
     * 4. Crea la orden.
     *
     * Si el saldo no alcanza, PostgreSQL rechaza toda
     * la transacción y no se contacta con FazerCards.
     */
    const {
      data: reserveData,
      error: reserveError,
    } = await supabaseAdmin.rpc(
      "create_gift_card_order_and_reserve_balance",
      {
        p_user_id: user.id,
        p_username: username,
        p_email: email,
        p_category_id: CATEGORY_ID,
        p_card_id: cardId,
        p_offer_name: offerName,
        p_quantity: quantity,
        p_retail_price: retailTotal,
        p_supplier_price: supplierTotal,
        p_idempotency_key: idempotencyKey,
      },
    );

    if (reserveError) {
      const rpcMessage =
        getRpcErrorMessage(reserveError);

      console.error(
        "[STORE GAMING] Error en reserva de saldo:",
        rpcMessage,
      );

      if (rpcMessage.includes("INSUFFICIENT_BALANCE")) {
        return json(
          {
            success: false,
            code: "INSUFFICIENT_BALANCE",
            error: "No tienes saldo suficiente para realizar esta compra.",
            required_balance: retailTotal,
            currency: "USD",
          },
          402,
        );
      }

      if (rpcMessage.includes("PROFILE_NOT_FOUND")) {
        return json(
          {
            success: false,
            code: "PROFILE_NOT_FOUND",
            error: "No existe un perfil para esta cuenta.",
          },
          404,
        );
      }

      if (rpcMessage.includes("IDEMPOTENCY_KEY_CONFLICT")) {
        return json(
          {
            success: false,
            code: "IDEMPOTENCY_KEY_CONFLICT",
            error: "La clave de compra pertenece a otra solicitud.",
          },
          409,
        );
      }

      if (rpcMessage.includes("INVALID_ORDER_DATA")) {
        return json(
          {
            success: false,
            code: "INVALID_ORDER_DATA",
            error: "Los datos de la compra no son válidos.",
          },
          400,
        );
      }

      if (rpcMessage.includes("QUANTITY_LIMIT_EXCEEDED")) {
        return json(
          {
            success: false,
            code: "QUANTITY_LIMIT_EXCEEDED",
            error: "Se superó el límite de tarjetas por compra.",
          },
          400,
        );
      }

      return json(
        {
          success: false,
          error: "No se pudo reservar el saldo ni crear la orden.",
        },
        500,
      );
    }

    const reserveRow = Array.isArray(reserveData)
      ? reserveData[0]
      : reserveData;

    if (!isObject(reserveRow)) {
      console.error(
        "[STORE GAMING] Respuesta inesperada de RPC:",
        reserveData,
      );

      return json(
        {
          success: false,
          error: "La base de datos devolvió una respuesta inesperada.",
        },
        500,
      );
    }

    const internalOrderId = getText(
      reserveRow.order_id ??
        reserveRow.gift_card_order_id ??
        reserveRow.id,
    );

    const orderStatus = getText(
      reserveRow.order_status ??
        reserveRow.status,
    );

    const createdValue =
      reserveRow.created ?? reserveRow.is_new;

    const isNewOrder =
      createdValue === true ||
      createdValue === 1 ||
      createdValue === "true";

    if (!internalOrderId) {
      console.error(
        "[STORE GAMING] RPC sin ID de orden:",
        reserveData,
      );

      return json(
        {
          success: false,
          error: "No se recibió el identificador de la orden.",
        },
        500,
      );
    }

    /*
     * Una orden existente nunca se vuelve a enviar al proveedor.
     * La RPC también comprueba que la clave pertenezca al usuario.
     */
    if (!isNewOrder) {
      return getDuplicateResponse(
        internalOrderId,
        orderStatus || "PENDING",
      );
    }

    reservedOrderId = internalOrderId;

    /*
     * SOLO después de reservar el saldo se envía la compra.
     */
    let supplierResponse: Response;

    try {
      supplierResponse = await fetch(
        `${FAZER_API_BASE}/giftcards/order`,
        {
          method: "POST",
          headers: {
            "X-API-Key": FAZER_API_KEY,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            category_id: CATEGORY_ID,
            card_id: cardId,
            quantity,
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(30000),
        },
      );
    } catch (error) {
      /*
       * Un timeout no demuestra que FazerCards no haya recibido
       * la solicitud. Nunca reembolsar automáticamente en este caso.
       */
      console.error(
        "[STORE GAMING] Resultado incierto del proveedor:",
        error,
      );

      const { error: updateError } =
        await supabaseAdmin
          .from("gift_card_orders")
          .update({
            status: "SUPPLIER_PENDING",
            supplier_response: {
              message:
                "No se pudo confirmar la respuesta HTTP del proveedor.",
            },
            updated_at: new Date().toISOString(),
          })
          .eq("id", internalOrderId)
          .eq("user_id", user.id);

      if (updateError) {
        console.error(
          "[STORE GAMING] Error guardando pendiente:",
          updateError,
        );
      }

      return json(
        {
          success: true,
          pending: true,
          orderId: internalOrderId,
          status: "SUPPLIER_PENDING",
          message:
            "La orden quedó pendiente de confirmación. No repitas la compra.",
        },
        202,
      );
    }

    const supplierPayload =
      await readResponse(supplierResponse);

    const supplierOrderId =
      getProviderOrderId(supplierPayload);

    const supplierStatus =
      getProviderStatus(supplierPayload);

    /*
     * Rechazo HTTP del proveedor.
     */
    if (!supplierResponse.ok) {
      const ambiguous =
        supplierResponse.status >= 500 ||
        supplierResponse.status === 429;

      const { error: updateError } =
        await supabaseAdmin
          .from("gift_card_orders")
          .update({
            ...(supplierOrderId
              ? { supplier_order_id: supplierOrderId }
              : {}),
            supplier_response: isObject(supplierPayload)
              ? supplierPayload
              : { response: supplierPayload },
            status: ambiguous
              ? "SUPPLIER_PENDING"
              : "FAILED",
            ...(!ambiguous
              ? { failed_at: new Date().toISOString() }
              : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("id", internalOrderId)
          .eq("user_id", user.id);

      if (updateError) {
        console.error(
          "[STORE GAMING] Error guardando respuesta:",
          updateError,
        );

        return json(
          {
            success: false,
            error: "La orden requiere revisión.",
            orderId: internalOrderId,
          },
          500,
        );
      }

      if (ambiguous) {
        return json(
          {
            success: true,
            pending: true,
            orderId: internalOrderId,
            supplierOrderId: supplierOrderId || null,
            status: "SUPPLIER_PENDING",
            message:
              "El resultado del proveedor es incierto. No repitas la compra.",
          },
          202,
        );
      }

      const { error: refundError } =
        await supabaseAdmin.rpc(
          "refund_gift_card_order",
          {
            p_order_id: internalOrderId,
          },
        );

      if (refundError) {
        console.error(
          "[STORE GAMING] Error reembolsando:",
          refundError,
        );

        return json(
          {
            success: false,
            error:
              "El proveedor rechazó la compra, pero el reembolso necesita revisión.",
            orderId: internalOrderId,
          },
          500,
        );
      }

      return json(
        {
          success: false,
          code: "SUPPLIER_REJECTED",
          error: "FazerCards rechazó la compra. El saldo fue devuelto.",
          orderId: internalOrderId,
          status: "REFUNDED",
        },
        400,
      );
    }

    /*
     * Analizar respuesta de FazerCards.
     */
    const normalizedStatus =
      supplierStatus || "PENDING";

    const completedStatuses = [
      "COMPLETED",
      "COMPLETE",
      "SUCCESS",
      "SUCCEEDED",
      "DELIVERED",
      "DONE",
    ];

    const failedStatuses = [
      "FAILED",
      "FAILURE",
      "REJECTED",
      "DECLINED",
      "DENIED",
      "ERROR",
    ];

    const codes = getProviderCodes(supplierPayload);

    const hasCodes =
      (Array.isArray(codes) && codes.length > 0) ||
      (
        typeof codes === "string" &&
        codes.trim().length > 0
      );

    /*
     * HTTP 200 no significa necesariamente que la tarjeta
     * haya sido entregada.
     */
    const isCompleted =
      completedStatuses.includes(normalizedStatus) &&
      hasCodes;

    const isFailed =
      failedStatuses.includes(normalizedStatus);

    const nextStatus = isCompleted
      ? "COMPLETED"
      : isFailed
        ? "FAILED"
        : "SUPPLIER_PENDING";

    const updatePayload: Record<string, unknown> = {
      ...(supplierOrderId
        ? { supplier_order_id: supplierOrderId }
        : {}),
      supplier_response: isObject(supplierPayload)
        ? supplierPayload
        : { response: supplierPayload },
      status: nextStatus,
      updated_at: new Date().toISOString(),
      ...(isCompleted
        ? {
            gift_codes: codes,
            completed_at: new Date().toISOString(),
          }
        : {}),
      ...(isFailed
        ? {
            failed_at: new Date().toISOString(),
          }
        : {}),
    };

    const { error: saveError } =
      await supabaseAdmin
        .from("gift_card_orders")
        .update(updatePayload)
        .eq("id", internalOrderId)
        .eq("user_id", user.id);

    if (saveError) {
      console.error(
        "[STORE GAMING] Error guardando orden:",
        saveError,
      );

      return json(
        {
          success: false,
          error:
            "El proveedor respondió, pero no se pudo guardar la respuesta. La orden requiere revisión.",
          orderId: internalOrderId,
          supplierOrderId: supplierOrderId || null,
        },
        500,
      );
    }

    /*
     * Si el proveedor confirmó el fallo, devolver el saldo.
     */
    if (isFailed) {
      const { error: refundError } =
        await supabaseAdmin.rpc(
          "refund_gift_card_order",
          {
            p_order_id: internalOrderId,
          },
        );

      if (refundError) {
        console.error(
          "[STORE GAMING] Error reembolsando orden fallida:",
          refundError,
        );

        return json(
          {
            success: false,
            error:
              "La compra falló, pero el reembolso necesita revisión.",
            orderId: internalOrderId,
          },
          500,
        );
      }

      return json({
        success: false,
        orderId: internalOrderId,
        supplierOrderId: supplierOrderId || null,
        status: "REFUNDED",
        message:
          "FazerCards indicó que la compra falló. El saldo fue devuelto.",
      });
    }

    if (isCompleted) {
      return json({
        success: true,
        orderId: internalOrderId,
        supplierOrderId: supplierOrderId || null,
        status: "COMPLETED",
        gift_codes: codes,
        message: "Compra completada correctamente.",
      });
    }

    return json(
      {
        success: true,
        pending: true,
        orderId: internalOrderId,
        supplierOrderId: supplierOrderId || null,
        supplier_status: normalizedStatus,
        status: "SUPPLIER_PENDING",
        message:
          "La orden está pendiente de confirmación o entrega por FazerCards.",
      },
      202,
    );
  } catch (error) {
    console.error(
      "[STORE GAMING] Error inesperado en la compra:",
      error,
    );

    /*
     * Si ya se reservó el saldo, conservar la orden para revisión.
     * No repetir la llamada al proveedor ni devolver dinero
     * cuando el resultado de la compra sea incierto.
     */
    if (
      reservedOrderId &&
      SUPABASE_URL &&
      SUPABASE_SERVICE_ROLE_KEY
    ) {
      try {
        const supabaseAdmin = createClient(
          SUPABASE_URL,
          SUPABASE_SERVICE_ROLE_KEY,
          {
            auth: {
              autoRefreshToken: false,
              persistSession: false,
            },
          },
        );

        await supabaseAdmin
          .from("gift_card_orders")
          .update({
            status: "SUPPLIER_PENDING",
            updated_at: new Date().toISOString(),
          })
          .eq("id", reservedOrderId)
          .in("status", ["PENDING", "PROCESSING"]);
      } catch (saveError) {
        console.error(
          "[STORE GAMING] Error guardando estado pendiente:",
          saveError,
        );
      }
    }

    return json(
      {
        success: false,
        error:
          "Ocurrió un error procesando la compra. Revisa el estado de la orden antes de intentarlo nuevamente.",
        ...(reservedOrderId
          ? { orderId: reservedOrderId }
          : {}),
      },
      500,
    );
  }
}
