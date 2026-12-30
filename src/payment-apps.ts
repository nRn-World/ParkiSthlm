// Operatörs- och platsspecifik betalningsapp-information för Stockholms parkeringar.
import type { ParkingPlace, TariffId } from "./data";

export type PaymentAppId =
  | "parkster"
  | "epark"
  | "easypark"
  | "mobill"
  | "aimo"
  | "apcoa"
  | "autopay";

export type PaymentAppInfo = {
  id: PaymentAppId;
  label: string;
  badge?: string;
  color: string;
  shortMark: string;
  iconFile: string;
  androidPackage: string;
  iosUrl: string;
  androidUrl: string;
  webUrl: string;
};

export type ParkingPaymentGuide = {
  operatorLabel: string;
  headline: string;
  note: string;
  free: boolean;
  apps: PaymentAppInfo[];
  facilityUrl?: string;
  facilityNumber?: string;
};

export const PAYMENT_APPS: Record<PaymentAppId, PaymentAppInfo> = {
  parkster: {
    id: "parkster",
    label: "Parkster",
    badge: "0 kr serviceavgift",
    color: "#0055a5",
    shortMark: "P",
    iconFile: "icons/payment/parkster.png",
    androidPackage: "se.parkster.client.android",
    iosUrl: "https://apps.apple.com/se/app/parkster-smidig-parkering/id533140250",
    androidUrl: "https://play.google.com/store/apps/details?id=se.parkster.client.android&hl=sv",
    webUrl: "https://www.parkster.com/se/sv/sa-fungerar-det/",
  },
  epark: {
    id: "epark",
    label: "ePARK",
    badge: "0 kr med BankID",
    color: "#0b875b",
    shortMark: "eP",
    iconFile: "icons/payment/epark.png",
    androidPackage: "se.netix.eparkera",
    iosUrl: "https://apps.apple.com/se/app/epark-snabb-enkel-parkering/id500644505",
    androidUrl: "https://play.google.com/store/apps/details?id=se.netix.eparkera&hl=sv",
    webUrl: "https://www.eparkera.se/",
  },
  easypark: {
    id: "easypark",
    label: "EasyPark",
    badge: "Webbapp 0 kr avgift",
    color: "#6b1fa2",
    shortMark: "EP",
    iconFile: "icons/payment/easypark.png",
    androidPackage: "net.easypark.android",
    iosUrl: "https://apps.apple.com/se/app/easypark-din-parkeringsapp/id449594317",
    androidUrl: "https://play.google.com/store/apps/details?id=net.easypark.android",
    webUrl: "https://www.easypark.com/sv-se/sa-fungerar-det",
  },
  mobill: {
    id: "mobill",
    label: "Mobill",
    color: "#e65100",
    shortMark: "M",
    iconFile: "icons/payment/mobill.png",
    androidPackage: "se.mobill.parking",
    iosUrl: "https://apps.apple.com/se/app/mobill-parkering-laddning/id1066302005",
    androidUrl: "https://play.google.com/store/apps/details?id=se.mobill.parking&hl=sv",
    webUrl: "https://www.mobill.se/",
  },
  aimo: {
    id: "aimo",
    label: "Aimo",
    badge: "Aimo Park",
    color: "#007a78",
    shortMark: "A",
    iconFile: "icons/payment/aimo.png",
    androidPackage: "com.aimoone.app",
    iosUrl: "https://apps.apple.com/se/app/aimo-parkera-ladda/id1580733496",
    androidUrl: "https://play.google.com/store/apps/details?id=com.aimoone.app&hl=sv",
    webUrl: "https://www.aimopark.se/sv-se/betala-parkering/",
  },
  apcoa: {
    id: "apcoa",
    label: "APCOA FLOW",
    badge: "APCOA",
    color: "#004b93",
    shortMark: "AF",
    iconFile: "icons/payment/apcoa.png",
    androidPackage: "com.europark.mobilparkering",
    iosUrl: "https://apps.apple.com/se/app/apcoa-flow/id1354962285",
    androidUrl: "https://play.google.com/store/apps/details?id=com.europark.mobilparkering&hl=sv",
    webUrl: "https://www.apcoa.se/apcoa-flow/",
  },
  autopay: {
    id: "autopay",
    label: "Autopay",
    badge: "Parkman / Kamera",
    color: "#1565c0",
    shortMark: "AP",
    iconFile: "icons/payment/autopay.png",
    androidPackage: "io.autopay.mobileApp",
    iosUrl: "https://apps.apple.com/se/app/autopay-park-charge/id6444444549",
    androidUrl: "https://play.google.com/store/apps/details?id=io.autopay.mobileApp",
    webUrl: "https://autopay.io/",
  },
};

const STOCKHOLM_OFFICIAL_APPS: PaymentAppId[] = ["parkster", "epark", "easypark", "mobill"];

function pickApps(ids: PaymentAppId[]): PaymentAppInfo[] {
  return ids.map((id) => PAYMENT_APPS[id]);
}

function detectOperatorApps(text: string): { operatorLabel: string; apps: PaymentAppId[] } | null {
  const hay = text.toLowerCase();
  if (hay.includes("aimo") || hay.includes("q-park") || hay.includes("qpark")) {
    return { operatorLabel: "Aimo Park", apps: ["aimo", "easypark"] };
  }
  if (hay.includes("apcoa") || hay.includes("europark")) {
    return { operatorLabel: "APCOA Parking", apps: ["apcoa", "easypark"] };
  }
  if (hay.includes("stockholm parkering") || hay.includes("stockholms stads parkering")) {
    return { operatorLabel: "Stockholm Parkering", apps: STOCKHOLM_OFFICIAL_APPS };
  }
  if (hay.includes("stockholms stad") || hay.includes("solna stad") || hay.includes("sundbyberg")) {
    return { operatorLabel: "Kommunal parkering", apps: STOCKHOLM_OFFICIAL_APPS };
  }
  if (hay.includes("parkman") || hay.includes("autopay")) {
    return { operatorLabel: "Parkman / Autopay", apps: ["autopay", "easypark"] };
  }
  if (hay.includes("nacka") || hay.includes("huddinge") || hay.includes("sollentuna") || hay.includes("haninge") || hay.includes("täby") || hay.includes("danderyd")) {
    return { operatorLabel: "Kommunal parkering", apps: ["easypark", "parkster", "mobill", "epark"] };
  }
  if (hay.includes("corepark") || hay.includes("smart parkering") || hay.includes("securitas")) {
    return { operatorLabel: "Privat operatör", apps: ["easypark", "parkster", "epark"] };
  }
  return null;
}

export function resolveParkingPaymentGuide(
  place: ParkingPlace,
  tariff: TariffId | null,
): ParkingPaymentGuide {
  if (place.free) {
    return {
      operatorLabel: place.operator || "Avgiftsfri parkering",
      headline: "Avgiftsfri parkering – ingen betalapp behövs",
      note: "Kontrollera alltid skyltningen på plats – P-skiva eller maxtid kan gälla.",
      free: true,
      apps: [],
      facilityUrl: place.facilityUrl,
      facilityNumber: place.facilityNumber,
    };
  }

  const opLower = (place.operator ?? "").toLowerCase();
  if (opLower.includes("skidata") || opLower.includes("parkaden")) {
    return {
      operatorLabel: place.operator || "Kort / betalautomat",
      headline: "Ingen parkeringsapp – betala i automat eller online",
      // Platsens anteckning visas redan en gång ovanför betalningen – inte två gånger.
      note: "",
      free: false,
      apps: [],
    };
  }

  // 1. Explicita betalningsappar angivna på platsen (t.ex. köpcentrum, garage, OSM payment:*-taggar)
  if (place.paymentTags && place.paymentTags.length > 0) {
    const matched = place.paymentTags.filter((id): id is PaymentAppId => id in PAYMENT_APPS);
    if (matched.length > 0) {
      const label = place.operator || "Platsens betalapp";
      const primary = PAYMENT_APPS[matched[0]];
      return {
        operatorLabel: label,
        headline: matched.length === 1
          ? `Betala med ${primary.label}`
          : `Gäller här: ${matched.map((id) => PAYMENT_APPS[id].label).join(", ")}`,
        note: "Kontrollera alltid zonkod och skyltning vid infarten innan du startar parkeringen.",
        free: false,
        apps: pickApps(matched),
        facilityUrl: place.facilityUrl,
        facilityNumber: place.facilityNumber,
      };
    }
  }

  // 2. Stockholm Parkering (officiellt anläggnings-API)
  if (place.source === "api") {
    const facilityRef = place.facilityNumber ? ` · Anläggning ${place.facilityNumber}` : "";
    return {
      operatorLabel: `Stockholm Parkering${facilityRef}`,
      headline: "Stockholm Parkering · välj din betalapp",
      note: "Förskottsbetalning gäller. Kontrollera 5-siffrig områdeskod på skylten.",
      free: false,
      apps: pickApps(STOCKHOLM_OFFICIAL_APPS),
      facilityUrl: place.facilityUrl,
      facilityNumber: place.facilityNumber,
    };
  }

  // 3. Matcha känd operatör från operator/namn (t.ex. Aimo Park, APCOA, Parkman) FÖRE gatumarkstaxa
  const detected = detectOperatorApps(`${place.operator ?? ""} ${place.name} ${place.note}`);
  if (detected) {
    const primary = PAYMENT_APPS[detected.apps[0]];
    return {
      operatorLabel: place.operator || detected.operatorLabel,
      headline: detected.apps.length === 1
        ? `Betala med ${primary.label}`
        : `${detected.operatorLabel} · ${detected.apps.map((id) => PAYMENT_APPS[id].label).join(" / ")}`,
      note: "Kontrollera områdeskoden på skylten vid infarten innan du startar parkeringen.",
      free: false,
      apps: pickApps(detected.apps),
      facilityUrl: place.facilityUrl,
    };
  }

  // 4. Stockholms stads gatumark (Taxa 1–5 eller officiell gatuföreskrift)
  if (tariff || place.source === "stockholm-open-data") {
    return {
      operatorLabel: tariff ? `Stockholms stad · Taxa ${tariff}` : "Stockholms stad",
      headline: "Stockholms stad · välj din betalapp",
      note: "Parkster (konto) och ePARK (BankID) har 0 kr serviceavgift. Zonkoden på skylten avgör.",
      free: false,
      apps: pickApps(STOCKHOLM_OFFICIAL_APPS),
      facilityUrl: place.facilityUrl,
    };
  }

  // 5. Övriga mark-/områdesparkeringar där operatör saknas i datan
  return {
    operatorLabel: place.operator || "Operatör ej angiven i kartdata",
    headline: "Se skylten på plats för rätt betalapp",
    note: "Operatör saknas för denna plats i kartdatan – kontrollera skylten på plats för zonkod och app.",
    free: false,
    apps: pickApps(["easypark", "parkster"]),
    facilityUrl: place.facilityUrl,
  };
}
