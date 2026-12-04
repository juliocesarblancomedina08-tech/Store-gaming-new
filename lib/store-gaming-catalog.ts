
import { ARENA_BREAKOUT } from "./games/arena-breakout";
import { BLOOD_STRIKE } from "./games/blood-strike";
import { CALL_OF_DUTY } from "./games/call-of-duty";
import { DELTA_FORCE_CATEGORY_ID, DELTA_FORCE_OFFERS } from "./games/delta-force";
import { FC_MOBILE_ID } from "./games/fc-mobile-id";
import { FREE_FIRE_ID } from "./games/free-fire-id";
import { FREE_FIRE_LATAM } from "./games/free-fire-latam";
import { GENSHIN_IMPACT_GLOBAL } from "./games/genshin-impact-global";
import { HONOR_OF_KINGS } from "./games/honor-of-kings";
import { LEAGUE_OF_LEGENDS_ID } from "./games/league-of-legends-id";
import { LORDS_MOBILE } from "./games/lords-mobile";
import { MOBILE_LEGENDS_GLOBAL } from "./games/mobile-legends-global";
import {
  MOBILE_LEGENDS_CATEGORY_ID,
  MOBILE_LEGENDS_GAME_NAME,
  MOBILE_LEGENDS_OFFERS,
  calculateMobileLegendsPrice,
} from "./games/mobile-legends";
import { SAUSAGE_MAN } from "./games/sausage-man";

export type CatalogOffer = {
  id: string;
  name: string;
  displayName: string;
  price: number;
  vipPrice?: number;
  currency: "USD";
  published: boolean;
};

export type CatalogProduct = {
  id: string;
  name: string;
  type: "topup" | "gift_card";
  route: string;
  region?: string;
  dynamic: boolean;
  published: boolean;
  fields: {
    key: string;
    label: string;
    type: string;
    required: boolean;
  }[];
  offers: CatalogOffer[];
};

function normalizeOffers(offers: readonly any[]): CatalogOffer[] {
  return offers
    .filter(
      (offer) =>
        typeof offer.id === "string" &&
        typeof offer.name === "string" &&
        typeof offer.price === "number" &&
        Number.isFinite(offer.price) &&
        offer.price >= 0
    )
    .map((offer) => {
      const normalized: CatalogOffer = {
        id: offer.id,
        name: offer.name,
        displayName:
          offer.displayName || offer.display || offer.name,
        price: Number(offer.price.toFixed(4)),
        currency: "USD",
        published: true,
      };

      if (
        typeof offer.vipPrice === "number" &&
        Number.isFinite(offer.vipPrice) &&
        offer.vipPrice >= 0
      ) {
        normalized.vipPrice = Number(
          offer.vipPrice.toFixed(4)
        );
      }

      return normalized;
    });
}

function field(
  key = "player_id",
  label = "Player ID"
) {
  return [{
    key,
    label,
    type: "text",
    required: true,
  }];
}

function topup(
  id: string,
  name: string,
  route: string,
  offers: readonly any[],
  fields = field(),
  dynamic = false
): CatalogProduct {
  return {
    id,
    name,
    type: "topup",
    route,
    dynamic,
    published: true,
    fields,
    offers: normalizeOffers(offers),
  };
}

function giftCard(
  id: string,
  name: string,
  route: string,
  region: string,
  offers: CatalogOffer[] = [],
  dynamic = true
): CatalogProduct {
  return {
    id,
    name,
    type: "gift_card",
    route,
    region,
    dynamic,
    published: true,
    fields: [],
    offers,
  };
}

const twoPlayerFields = [
  {
    key: "id_jugador",
    label: "ID de jugador",
    type: "text",
    required: true,
  },
  {
    key: "id_servidor",
    label: "ID de servidor",
    type: "text",
    required: true,
  },
];

const genshinFields = [
  {
    key: "player_id",
    label: "Player ID",
    type: "text",
    required: true,
  },
  {
    key: "server",
    label: "Servidor",
    type: "select",
    required: true,
  },
];

/* =====================================================
   TOP UP
===================================================== */

export const TOPUP_CATALOG: CatalogProduct[] = [
  topup(
    "arena-breakout",
    "Arena Breakout",
    "/games/arena-breakout",
    ARENA_BREAKOUT.offers
  ),

  topup(
    "blood-strike",
    "Blood Strike",
    "/games/blood-strike",
    BLOOD_STRIKE.offers
  ),

  topup(
    "call-of-duty-mobile-us",
    "Call of Duty Mobile - Activision (EE. UU.)",
    "/games/call-of-duty",
    CALL_OF_DUTY.offers,
    field("user_id", "ID de usuario")
  ),

  topup(
    DELTA_FORCE_CATEGORY_ID,
    "Delta Force",
    "/games/delta-force",
    DELTA_FORCE_OFFERS
  ),

  topup(
    "fc-mobile-id",
    "FC Mobile ID",
    "/games/fc-mobile-id",
    FC_MOBILE_ID.offers
  ),

  topup(
    "free-fire-id",
    "Free Fire ID",
    "/games/free-fire-id",
    FREE_FIRE_ID.offers
  ),

  topup(
    "free-fire-latam",
    "Free Fire LATAM",
    "/games/free-fire-latam",
    FREE_FIRE_LATAM.offers
  ),

  topup(
    GENSHIN_IMPACT_GLOBAL.categoryId,
    GENSHIN_IMPACT_GLOBAL.game,
    "/games/genshin-impact-global",
    [],
    genshinFields,
    true
  ),

  topup(
    "honor-of-kings",
    "Honor of Kings",
    "/games/honor-of-kings",
    HONOR_OF_KINGS.offers
  ),

  topup(
    "league-of-legends-id",
    "League of Legends ID",
    "/games/league-of-legends-id",
    LEAGUE_OF_LEGENDS_ID.offers
  ),

  topup(
    "lords-mobile",
    "Lords Mobile",
    "/games/lords-mobile",
    LORDS_MOBILE.offers
  ),

  topup(
    "mobile-legends-global",
    "Mobile Legends Global",
    "/games/mobile-legends-global",
    MOBILE_LEGENDS_GLOBAL.offers,
    twoPlayerFields
  ),

  topup(
    MOBILE_LEGENDS_CATEGORY_ID,
    MOBILE_LEGENDS_GAME_NAME,
    "/games/mobile-legends",
    MOBILE_LEGENDS_OFFERS.map((offer) => ({
      id: offer.id,
      name: offer.name,
      displayName: offer.name,
      price: calculateMobileLegendsPrice(
        offer.supplierPrice,
        false
      ),
      vipPrice: calculateMobileLegendsPrice(
        offer.supplierPrice,
        true
      ),
    })),
    twoPlayerFields
  ),

  topup(
    "sausage-man",
    "Sausage Man",
    "/games/sausage-man",
    SAUSAGE_MAN.offers,
    field("character_id", "Character ID")
  ),
];

/* =====================================================
   GIFT CARDS
===================================================== */

const freeFireGlobalOffers: CatalogOffer[] = [
  { id: "ff-global-1", name: "110 Diamantes", displayName: "110 Diamantes", price: 1.00, currency: "USD", published: true },
  { id: "ff-global-2", name: "231 Diamantes", displayName: "231 Diamantes", price: 2.00, currency: "USD", published: true },
  { id: "ff-global-5", name: "583 Diamantes", displayName: "583 Diamantes", price: 5.00, currency: "USD", published: true },
  { id: "ff-global-10", name: "1188 Diamantes", displayName: "1188 Diamantes", price: 10.00, currency: "USD", published: true },
  { id: "ff-global-20", name: "2420 Diamantes", displayName: "2420 Diamantes", price: 20.00, currency: "USD", published: true },
];

const robloxUsaOffers: CatalogOffer[] = [
  { id: "roblox-us-1", name: "3 USD", displayName: "3 USD", price: 3.18, currency: "USD", published: true },
  { id: "roblox-us-2", name: "4 USD", displayName: "4 USD", price: 4.19, currency: "USD", published: true },
  { id: "roblox-us-3", name: "5 USD", displayName: "5 USD", price: 5.19, currency: "USD", published: true },
  { id: "roblox-us-4", name: "10 USD", displayName: "10 USD", price: 10.29, currency: "USD", published: true },
  { id: "roblox-us-5", name: "15 USD", displayName: "15 USD", price: 15.39, currency: "USD", published: true },
  { id: "roblox-us-6", name: "20 USD", displayName: "20 USD", price: 20.49, currency: "USD", published: true },
  { id: "roblox-us-7", name: "25 USD", displayName: "25 USD", price: 25.59, currency: "USD", published: true },
  { id: "roblox-us-8", name: "30 USD", displayName: "30 USD", price: 30.69, currency: "USD", published: true },
  { id: "roblox-us-9", name: "50 USD", displayName: "50 USD", price: 50.99, currency: "USD", published: true },
  { id: "roblox-us-10", name: "75 USD", displayName: "75 USD", price: 76.49, currency: "USD", published: true },
  { id: "roblox-us-11", name: "100 USD", displayName: "100 USD", price: 101.99, currency: "USD", published: true },
  { id: "roblox-us-12", name: "200 USD", displayName: "200 USD", price: 203.99, currency: "USD", published: true },
];

export const GIFT_CARD_CATALOG: CatalogProduct[] = [
  giftCard("garena-free-fire-global", "Garena Free Fire Global", "/gift-cards/garena-free-fire-global", "GLOBAL", freeFireGlobalOffers, false),
  giftCard("roblox-global", "Roblox Global", "/gift-cards/roblox-global", "GLOBAL"),
  giftCard("roblox-ru", "Roblox RU", "/gift-cards/roblox-ru", "RUSIA"),
  giftCard("roblox-eeuu", "Roblox EE. UU.", "/gift-cards/roblox-eeuu", "EE.UU", robloxUsaOffers, false),
  giftCard("roblox-id", "Roblox ID", "/gift-cards/roblox-id", "INDONESIA"),
  giftCard("arena-breakout", "Arena Breakout", "/gift-cards/arena-breakout", "GLOBAL"),
  giftCard("fortnite-ae", "Fortnite AE", "/gift-cards/fortnite-ae", "EMIRATOS ÁRABES"),
  giftCard("fortnite-suiza", "Fortnite Suiza", "/gift-cards/fortnite-suiza", "SUIZA"),
  giftCard("fortnite-eeuu", "Fortnite EE. UU.", "/gift-cards/fortnite-eeuu", "EE.UU"),
  giftCard("fortnite-de", "Fortnite Alemania", "/gift-cards/fortnite-de", "ALEMANIA"),
  giftCard("fortnite-ue", "Fortnite Europa", "/gift-cards/fortnite-ue", "EUROPA"),
  giftCard("google-play-eeuu", "Google Play EE. UU.", "/gift-cards/google-play-eeuu", "EE.UU"),
  giftCard("google-play-brasil", "Google Play Brasil", "/gift-cards/google-play-brasil", "BRASIL"),
  giftCard("google-play-es", "Google Play España", "/gift-cards/google-play-es", "ESPAÑA"),
  giftCard("google-play-ae", "Google Play AE", "/gift-cards/google-play-ae", "EMIRATOS ÁRABES"),
  giftCard("google-play-id", "Google Play Indonesia", "/gift-cards/google-play-id", "INDONESIA"),
  giftCard("league-of-legends-eeuu", "League of Legends EE. UU.", "/gift-cards/league-of-legends-eeuu", "EE.UU"),
  giftCard("league-of-legends-ru", "League of Legends Rusia", "/gift-cards/league-of-legends-ru", "RUSIA"),
  giftCard("razer-gold-eeuu", "Razer Gold EE. UU.", "/gift-cards/razer-gold-eeuu", "EE.UU"),
  giftCard("razer-gold-global", "Razer Gold Global", "/gift-cards/razer-gold-global", "GLOBAL"),
  giftCard("razer-gold-id", "Razer Gold Indonesia", "/gift-cards/razer-gold-id", "INDONESIA"),
  giftCard("razer-gold-mx", "Razer Gold México", "/gift-cards/razer-gold-mx", "MÉXICO"),
  giftCard("netflix-mx", "Netflix México", "/gift-cards/netflix-mx", "MÉXICO"),
  giftCard("netflix-eeuu", "Netflix EE. UU.", "/gift-cards/netflix-eeuu", "EE.UU"),
];

export const STORE_GAMING_CATALOG = {
  currency: "USD" as const,
  topups: TOPUP_CATALOG,
  giftCards: GIFT_CARD_CATALOG,
};

export function getPublishedCatalog() {
  return {
    currency: "USD" as const,
    topups: TOPUP_CATALOG
      .filter((product) => product.published)
      .map((product) => ({
        ...product,
        offers: product.offers.filter((offer) => offer.published),
      })),
    giftCards: GIFT_CARD_CATALOG
      .filter((product) => product.published)
      .map((product) => ({
        ...product,
        offers: product.offers.filter((offer) => offer.published),
      })),
  };
}
