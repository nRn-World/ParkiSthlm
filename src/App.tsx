import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Map as MapLibreMap, Marker as MapLibreMarker, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Feature as GeoFeature, FeatureCollection as GeoFeatureCollection } from "geojson";
import { ensureIdbVersion, idbDel, idbGet, idbSet } from "./idb-cache";
import { buildSearchPlan, matchesParkingFilters, matchesPlaceTypeFilters, mergeSameSpotMatches, matchesSearchText, parseSearchQuery, searchRelevance, stripSearchFilterWord } from "./parking-filter-logic.mjs";
import { trackEvent } from "./analytics";
import wazeLogo from "./assets/waze-logo.webp";
import { downloadTiles, nativeTileRequestTransform } from "./tile-cache";
import {
  cancelScheduledNotification,
  getCurrentLocation,
  initNativeShell,
  isNativeApp,
  locationErrorMessage,
  openExternalUrl as openNativeUrl,
  openNavigation,
  registerAndroidBackButton,
  requestNotificationPermission,
  scheduleNotificationAt,
  setNativeStatusBar,
  showNotification,
  watchLocation,
} from "./native";
import {
  MAX_FEE_CALCULATION_DAYS,
  type TariffFeeCalculation,
  calculateTariffFee,
  isTariffId,
  nextFreeBoundary,
  nextPriceChange,
} from "./tariff-pricing";
import {
  DRIVING_PITCH,
  OSM_RASTER_STYLE,
  applyMap3dInteractions,
  boundsOf,
  circlePolygon,
  emptyFeatureCollection,
  escapeHtml,
  makeMarkerElement,
  readMap3dEnabled,
  removeAllMarkers,
  syncMarkers,
  toLatLng,
  toLngLat,
  writeMap3dEnabled,
} from "./maplibre-map";

setWorkerUrl(workerUrl);
import { AnimatePresence, motion } from "framer-motion";
import {
  Accessibility,
  Bell,
  CreditCard,
  Database,
  Gauge,
  Home,
  ShieldCheck,
  Wallet,
  BellOff,
  BellRing,
  Bike,
  Box as BoxIcon,
  Building2,
  CarFront,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Crosshair,
  Download,
  ExternalLink,
  Heart,
  Info,
  ListFilter,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Menu,
  Moon,
  Navigation,
  ParkingCircle,
  RefreshCw,
  Route,
  Save,
  Search,
  Settings2,
  Share2,
  SlidersHorizontal,
  Sun,
  Warehouse,
  Wifi,
  WifiOff,
  X,
  Zap,
  Clock3,
  Timer as TimerIcon,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  distanceKm,
  getCurrentPrice,
  stockholmNow,
  stockholmWallToInstant,
  toStockholmWallClock,
  LOCAL_PARKING,
  OFFLINE_BASE_ROADS,
  type EvConnection,
  type ParkingPlace,
  STOCKHOLM_CENTER,
  TARIFFS,
  TAX_AREAS,
  TAX_STREETS,
  type LatLng,
  type TariffId,
} from "./data";
import { SV_LOCALE, getLang, getLocale, setLang } from "./i18n";
import { IntroVideo } from "./IntroVideo";
import { PaymentCard } from "./PaymentCard";
import { STOCKHOLM_HUBS } from "./stockholm-hubs";
import { applyPublicFacilitySources } from "./public-facility-sources";

type Category = "all" | "free" | "garage" | "street" | "disabled" | "ev" | "mc" | "resident" | TariffId;
type NavigationStep = { instruction: string; distance: number; location: LatLng };
type AreaScope = { center: LatLng; label: string; radiusKm: number };
type RouteInfo = {
  distance: number;
  minutes: number;
  fallback: boolean;
  destination: ParkingPlace;
  positions: LatLng[];
  steps: NavigationStep[];
  currentStep: number;
  remainingMeters: number;
  tracking: boolean;
  arrived: boolean;
};
type SearchLocation = { name: string; lat: number; lng: number; type: string };
type InstallPlatform = "android" | "ios";
type VehicleProfile = "car" | "ev" | "mc" | "disabled";
type ResultSort = "distance" | "price" | "free" | "power";
type EvConnectorFilter = "all" | "type2" | "ccs" | "chademo" | "tesla";
type ReminderLeadMinutes = 15 | 30;
type DiscTimer = { endsAt: number; minutes: number; placeId: string; placeName: string };
// En notis kan erbjuda en åtgärd, t.ex. Ångra efter ett misstag.
type NoticeAction = { label: string; run: () => void };
const DISC_TIMER_STORAGE_KEY = "parksthlm-disc-timer-v1";
const DISC_PRESETS = [30, 60, 120, 180];
const DISC_WARN_MINUTES = 10;
// P-skivan är ett tillval: den går att stänga av helt så att platskorten inte tjatar
// om timern. Valet sparas på enheten.
const DISC_ENABLED_STORAGE_KEY = "parksthlm-disc-enabled";
const readDiscEnabled = () => localStorage.getItem(DISC_ENABLED_STORAGE_KEY) !== "false";
type ParkedCar = {
  lat: number;
  lng: number;
  address: string;
  savedAt: number;
  note: string;
  spot: string;
  source: "parking" | "gps" | "search" | "map";
  // Taxeläget sparas vid parkeringstillfället. Äldre sparade bilar saknar fälten,
  // så de läses som null och appen visar då bara platsen.
  tariff: TariffId | null;
  tariffLabel: string | null;
  // Priset som visades på platsen, även när det är ett p-hus med fast avgift
  // (taxa 1–5 saknas då). Äldre sparade bilar saknar fältet.
  priceLabel: string | null;
  reminder: boolean;
  reminderLead?: ReminderLeadMinutes;
  // Regnr-snapshot från profilen vid parkeringstillfället (valfritt).
  reg: string | null;
};
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// Publika Overpass-instanser. openstreetmap.fr är mest stabil just nu,
// följt av private.coffee och overpass-api.de. Varje försök har en tidsgräns.
const OVERPASS_ENDPOINTS = [
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];
const OVERPASS_TIMEOUT_MS = 15_000;
const MAX_AREA_RADIUS_KM = 5;
const MAX_VISIBLE_MARKERS = 600;
const STOCKHOLM_DATA_BBOX = "59.15,17.70,59.50,18.35";
const NON_PUBLIC_OSM_ACCESS = new Set(["private", "no", "permit", "employees"]);
const PWA_INSTALL_DISMISSAL_KEY = "parksthlm-pwa-install-dismissed-v4";
const AREA_SEARCH_RADIUS_KM = 1.15;
const FAVORITES_STORAGE_KEY = "parksthlm-favorites-v1";
const PARKED_CAR_STORAGE_KEY = "parksthlm-parked-car-v1";
const VEHICLE_PROFILE_STORAGE_KEY = "parksthlm-vehicle-profile-v1";
const VEHICLE_REG_STORAGE_KEY = "parksthlm-vehicle-reg-v1";

// Svenskt regnr: versaler + siffror, max 7 tecken (ABC123 / ABC12X). Tomt = valfritt.
function normalizeReg(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
}
// Listan visar en sida i taget – annars går resten av de tusentals platserna inte att nå.
const RESULTS_PAGE_SIZE = 20;
const RESULT_SORTS: { value: ResultSort; label: string }[] = [
  { value: "distance", label: "Närmast" },
  { value: "price", label: "Billigast" },
  // Sorteringen ger ingen ny mängd – den flyttar bara platserna överst. Knappen
  // får heta det den gör, i konsistens med "Billigast".
  { value: "free", label: "Gratis först" },
];
const EV_RESULT_SORTS: { value: ResultSort; label: string }[] = [
  ...RESULT_SORTS,
  { value: "power", label: "Starkast" },
];
const REMINDER_LEAD_OPTIONS: ReminderLeadMinutes[] = [15, 30];
// Sparade bilar från äldre versioner saknar vald framförhållning. Femton minuter
// är samma beteende som tidigare och används därför som standard.
// Höjs när tolkningen av Trafikkontorets föreskrifter ändras – då måste gamla cachade
// poster läsas om i stället för att ligga kvar utan nya fält.
// 7: gatans namn kanoniserar stavfel och städar anläggningsnummer, så gamla
// cachade poster får inte komma tillbaka med den gamla texten.
const OFFICIAL_DATA_CACHE_VERSION = 7;
// Nycklarna byter version när tolkningen av en källa ändras. De gamla posterna
// raderas, så att en återvändande besökare aldrig får namn, taxer eller stavning
// som den tidigare tolkningen skrev ut ("Laddgata Hälsingegatan #1",
// "Österbergabackarna", "Viking P-Hus 101710").
const STALE_PARKING_CACHE_KEYS = [
  "parksthlm-api-v5", "parksthlm-ev-v3", "parksthlm-ocm-v2", "parksthlm-nobil-v2",
  "parksthlm-osm-garage-stockholm-v2", "parksthlm-osm-free-stockholm-v2",
  "parksthlm-stockholm-open-data-ptillaten-all-v6",
  "parksthlm-stockholm-open-data-prorelsehindrad-all-v6",
  "parksthlm-stockholm-open-data-pmotorcykel-all-v6",
];
const OFFLINE_MIN_ZOOM = 10;
const OFFLINE_MAX_ZOOM = 16;
// Tak för offline-nedladdningen: skyddar telefonens lagring och OpenStreetMap tileservrar.
const MAX_OFFLINE_TILES = 2500;
// Genomsnittlig OSM-tile är ca 25 kB.
const OFFLINE_TILE_KB = 25;

function offlineTileSizeLabel(tileCount: number) {
  return `${Math.max(1, Math.round((tileCount * OFFLINE_TILE_KB) / 1024))} MB`;
}

function collectOfflineTileUrls(bounds: { north: number; south: number; east: number; west: number }) {
  const urls: string[] = [];
  for (let zoom = OFFLINE_MIN_ZOOM; zoom <= OFFLINE_MAX_ZOOM; zoom += 1) {
    const tiles = 2 ** zoom;
    const xMin = Math.max(0, Math.floor(((bounds.west + 180) / 360) * tiles));
    const xMax = Math.min(tiles - 1, Math.floor(((bounds.east + 180) / 360) * tiles));
    if (xMax < xMin) continue;
    const latRad = (lat: number) => (lat * Math.PI) / 180;
    const yMin = Math.max(0, Math.floor((1 - Math.log(Math.tan(latRad(bounds.north)) + 1 / Math.cos(latRad(bounds.north))) / Math.PI) / 2 * tiles));
    const yMax = Math.min(tiles - 1, Math.floor((1 - Math.log(Math.tan(latRad(bounds.south)) + 1 / Math.cos(latRad(bounds.south))) / Math.PI) / 2 * tiles));
    if (yMax < yMin) continue;
    for (let x = xMin; x <= xMax; x += 1) {
      for (let y = yMin; y <= yMax; y += 1) {
        urls.push(`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`);
        // Avbryt tidigt i stället för att bygga en orimligt stor lista.
        if (urls.length > MAX_OFFLINE_TILES) return urls;
      }
    }
  }
  return urls;
}

const VEHICLE_PROFILES: Record<VehicleProfile, { label: string; filter: Category; description: string }> = {
  car: { label: "Bil", filter: "all", description: "Visar alla parkeringar" },
  ev: { label: "Elbil", filter: "ev", description: "Visar laddplatser" },
  mc: { label: "MC", filter: "mc", description: "Visar MC-parkeringar" },
  disabled: { label: "Rörelsehindrad", filter: "disabled", description: "Visar tillgängliga platser" },
};

function readLocalStorage<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

// Stora JSON-cachar (parkeringsdata, föreskrifter) ligger i IndexedDB – localStorage
// slår i taket vid ~5–10 MB. Gamla localStorage-poster läses en sista gång och
// flyttas över automatiskt. Små inställningar stannar i localStorage.
async function readJsonCache<T>(key: string): Promise<T | null> {
  const fromIdb = await idbGet<T>(key);
  if (fromIdb) return fromIdb;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    void idbSet(key, parsed);
    localStorage.removeItem(key);
    return parsed;
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // Cachen är valfri – ett misslyckat borttag stör inte appen.
    }
    return null;
  }
}

async function writeJsonCache(key: string, value: unknown): Promise<void> {
  if (await idbSet(key, value)) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // Cachen är valfri – full lagring ska inte krascha appen.
    }
  }
}

async function deleteJsonCache(key: string): Promise<void> {
  await idbDel(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Cachen är valfri – ett misslyckat borttag stör inte appen.
  }
}

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isMobileDevice() {
  return isIosDevice() || /Android/i.test(navigator.userAgent) || window.matchMedia("(max-width: 820px)").matches;
}

function hasRecentPwaInstallDismissal() {
  return sessionStorage.getItem(PWA_INSTALL_DISMISSAL_KEY) === "true";
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function reminderLeadOf(parked: ParkedCar | null | undefined): ReminderLeadMinutes {
  return parked?.reminderLead === 30 ? 30 : 15;
}

function normalizeParkedCar(value: ParkedCar | null): ParkedCar | null {
  if (!value) return null;
  return { ...value, priceLabel: value.priceLabel ?? null, reminderLead: reminderLeadOf(value) };
}

type ServiceSeason = { startMonth: number; startDay: number; endMonth: number; endDay: number };
type ServiceScheduleException = { parity?: "even" | "odd"; range?: ServiceSeason };
type ServiceScheduleRule = {
  weekday: number;
  startMinutes: number;
  endMinutes: number;
  requiredRange?: ServiceSeason;
  requiredParity?: "even" | "odd";
  exceptions: ServiceScheduleException[];
};
type ServiceOccurrence = { start: Date; end: Date };
type ResidentPermitInfo = { monthly: number | null; daily: number | null; unavailable: boolean; tariff: TariffId | null };

type EvOperator = { id: string; label: string; ios: string; android: string; site: string };

const SERVICE_WEEKDAYS = ["sondag", "mandag", "tisdag", "onsdag", "torsdag", "fredag", "lordag"];
const SERVICE_MONTHS: Record<string, number> = {
  januari: 1, februari: 2, mars: 3, april: 4, maj: 5, juni: 6,
  juli: 7, augusti: 8, september: 9, oktober: 10, november: 11, december: 12,
};
const SERVICE_SCHEDULE_CACHE = new Map<string, ServiceScheduleRule | null>();
const SERVICE_TONIGHT_HOURS = 24;
const SERVICE_WARNING_HOURS = 48;



// Operatörslänkarna identifierades mot officiella appbutiker och operatörssidor.
// De visas bara när platsens eget namn gör operatören trolig.
const EV_OPERATOR_APPS: Record<string, EvOperator> = {
  incharge: {
    id: "incharge",
    label: "Vattenfall InCharge",
    ios: "https://apps.apple.com/se/app/vattenfall-incharge/id885790133",
    android: "https://play.google.com/store/apps/details?id=nl.nuon.laadpunten&hl=en_US",
    site: "https://incharge.vattenfall.se/ladda-pa-vagen/hitta-laddstationer",
  },
  mer: {
    id: "mer",
    label: "Mer",
    ios: "https://apps.apple.com/se/app/mer-connect/id6468959214",
    android: "https://play.google.com/store/apps/details?id=eco.mer.connect.app&hl=en_US",
    site: "https://se.mer.eco/en/public-ev-charging/charging-map/",
  },
  recharge: {
    id: "recharge",
    label: "Recharge",
    ios: "https://apps.apple.com/se/app/recharge/id6472725802",
    android: "https://play.google.com/store/apps/details?id=no.recharge.app&hl=en_US",
    site: "https://rechargeinfra.com/charging-map/",
  },
  edri: {
    id: "edri",
    label: "E.ON Drive Public",
    ios: "https://apps.apple.com/se/app/e-on-drive-public/id6754163845",
    android: "https://play.google.com/store/apps/details?id=com.edri.dk",
    site: "https://www.edri.com/where-to-charge",
  },
  circlek: {
    id: "circlek",
    label: "Circle K Charge",
    ios: "https://apps.apple.com/se/app/circle-k-charge/id1495777592",
    android: "https://play.google.com/store/apps/details?id=com.circlek.ev",
    site: "https://www.circlek.se/laddning/laddkarta",
  },
  okq8: {
    id: "okq8",
    label: "OKQ8 Elbilsladdning",
    ios: "https://apps.apple.com/se/app/okq8-elbilsladdning/id1484918898",
    android: "https://play.google.com/store/apps/details?id=com.okq8.elbilsladdning",
    site: "https://www.okq8.se/elbilsladdning/ladda-pa-vagen/",
  },
  tesla: {
    id: "tesla",
    label: "Tesla",
    ios: "https://apps.apple.com/us/app/tesla/id582007913",
    android: "https://play.google.com/store/apps/details?id=com.teslamotors.tesla",
    site: "https://www.tesla.com/findus/list/superchargers/Sweden",
  },
  ionity: {
    id: "ionity",
    label: "Ionity",
    ios: "https://apps.apple.com/us/app/ionity/id1551448692",
    android: "https://play.google.com/store/apps/details?id=com.cleevio.ionity.android.app",
    site: "https://www.ionity.eu/network",
  },
  fastned: {
    id: "fastned",
    label: "Fastned",
    ios: "https://apps.apple.com/us/app/fastned-ev-charging-app/id1485702761",
    android: "https://play.google.com/store/apps/details?id=nl.fastned.my",
    site: "https://www.fastnedcharging.com/en/locations",
  },
};

function serviceDateInSeason(date: Date, season: ServiceSeason) {
  const value = (date.getMonth() + 1) * 100 + date.getDate();
  const start = season.startMonth * 100 + season.startDay;
  const end = season.endMonth * 100 + season.endDay;
  return start <= end ? value >= start && value <= end : value >= start || value <= end;
}

function isoWeekParity(date: Date): "even" | "odd" {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - day + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const firstDay = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDay + 3);
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
  return week % 2 === 0 ? "even" : "odd";
}

function parseServiceSchedule(text: string): ServiceScheduleRule | null {
  const cleaned = text.replace(/\s+/g, " ").replace(/[–—]/g, "-").trim();
  if (!cleaned) return null;
  const lower = normalize(cleaned);
  const weekday = SERVICE_WEEKDAYS.findIndex((day) => lower.includes(day));
  if (weekday < 0) return null;
  const timeMatch = lower.match(/(\d{1,2})[.:](\d{2})\s*(?:-|till)\s*(\d{1,2})[.:](\d{2})/);
  if (!timeMatch) return null;
  const startHour = Number(timeMatch[1]);
  const startMinute = Number(timeMatch[2]);
  const endHour = Number(timeMatch[3]);
  const endMinute = Number(timeMatch[4]);
  if (startHour > 24 || endHour > 24 || startMinute > 59 || endMinute > 59) return null;
  const rangePattern = /(\d{1,2})(?::e)?\s+([a-z]+)\s*(?:-|till)\s*(\d{1,2})(?::e)?\s+([a-z]+)/g;
  let requiredRange: ServiceSeason | undefined;
  let requiredParity: "even" | "odd" | undefined;
  const exceptions: ServiceScheduleException[] = [];
  let match: RegExpExecArray | null;
  while ((match = rangePattern.exec(lower)) !== null) {
    const startMonth = SERVICE_MONTHS[match[2]];
    const endMonth = SERVICE_MONTHS[match[4]];
    const startDay = Number(match[1]);
    const endDay = Number(match[3]);
    if (!startMonth || !endMonth || startDay < 1 || startDay > 31 || endDay < 1 || endDay > 31) continue;
    const range = { startMonth, startDay, endMonth, endDay };
    const contextStart = Math.max(0, match.index - 80);
    const context = lower.slice(contextStart, match.index + match[0].length + 20);
    const excluded = /\butom\b/.test(lower.slice(contextStart, match.index));
    const even = /\bjamna veck/.test(context);
    const odd = /\budda veck/.test(context);
    const parity = even === odd ? undefined : even ? "even" : "odd";
    if (excluded) {
      exceptions.push(parity ? { parity, range } : { range });
    } else if (!requiredRange) {
      requiredRange = range;
      requiredParity = parity;
    }
  }
  return {
    weekday,
    startMinutes: startHour * 60 + startMinute,
    endMinutes: endHour * 60 + endMinute,
    requiredRange,
    requiredParity,
    exceptions,
  };
}

function getServiceSchedule(text?: string | null): ServiceScheduleRule | null {
  if (!text) return null;
  const cached = SERVICE_SCHEDULE_CACHE.get(text);
  if (cached !== undefined) return cached;
  const parsed = parseServiceSchedule(text);
  SERVICE_SCHEDULE_CACHE.set(text, parsed);
  return parsed;
}

function serviceDateIsActive(rule: ServiceScheduleRule, date: Date) {
  if (rule.requiredRange && !serviceDateInSeason(date, rule.requiredRange)) return false;
  if (rule.requiredParity && isoWeekParity(date) !== rule.requiredParity) return false;
  return !rule.exceptions.some((exception) => {
    if (exception.parity && isoWeekParity(date) !== exception.parity) return false;
    if (exception.range && !serviceDateInSeason(date, exception.range)) return false;
    return true;
  });
}

function nextServiceOccurrence(text: string | null | undefined, from: Date, horizonHours = SERVICE_WARNING_HOURS): ServiceOccurrence | null {
  const rule = getServiceSchedule(text);
  if (!rule) return null;
  const horizonMs = horizonHours * 60 * 60 * 1000;
  const horizonEnd = from.getTime() + horizonMs;
  const lastOffset = Math.max(2, Math.ceil(horizonHours / 24) + 1);
  for (let offset = -1; offset <= lastOffset; offset += 1) {
    const day = new Date(from);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    if (day.getDay() !== rule.weekday || !serviceDateIsActive(rule, day)) continue;
    const start = new Date(day);
    start.setHours(Math.floor(rule.startMinutes / 60), rule.startMinutes % 60, 0, 0);
    const end = new Date(day);
    end.setHours(Math.floor(rule.endMinutes / 60), rule.endMinutes % 60, 0, 0);
    if (end.getTime() <= start.getTime()) end.setDate(end.getDate() + 1);
    if (end.getTime() > from.getTime() && start.getTime() <= horizonEnd) return { start, end };
  }
  return null;
}

function findServiceWarningNear(places: ParkingPlace[], lat: number, lng: number, from: Date, horizonHours = SERVICE_WARNING_HOURS, maxKm = 0.075): { place: ParkingPlace; occurrence: ServiceOccurrence } | null {
  let best: { place: ParkingPlace; occurrence: ServiceOccurrence } | null = null;
  places.forEach((place) => {
    if (!place.serviceText) return;
    if (distanceKm([lat, lng], [place.lat, place.lng]) > maxKm) return;
    const occurrence = nextServiceOccurrence(place.serviceText, from, horizonHours);
    if (!occurrence) return;
    if (!best || occurrence.start.getTime() < best.occurrence.start.getTime()) best = { place, occurrence };
  });
  return best;
}

function formatServiceOccurrence(occurrence: ServiceOccurrence, now: Date) {
  const time = `${formatClock(occurrence.start)}–${formatClock(occurrence.end)}`;
  if (occurrence.start.getTime() <= now.getTime() && occurrence.end.getTime() > now.getTime()) {
    return `Pågår nu till ${formatClock(occurrence.end)}`;
  }
  const startDay = new Date(occurrence.start);
  startDay.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (startDay.getTime() === today.getTime()) return `Idag ${time}`;
  if (startDay.getTime() === tomorrow.getTime()) return `I morgon ${time}`;
  return `${occurrence.start.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" })} ${time}`;
}

function residentPermitOf(text: string | null | undefined): ResidentPermitInfo | null {
  if (!text) return null;
  const lower = normalize(text);
  const tariffMatch = lower.match(/\btaxa\s*([1-5])(?!\d)/);
  const unavailable = /boende:\s*ingen/.test(lower);
  const monthlyMatch = lower.match(/boende:\s*([\d\s]+)\s*kr\/manad/);
  const dailyMatch = lower.match(/boende:\s*[\d\s]+\s*kr\/manad\s*eller\s*([\d\s]+)\s*kr\/dygn/);
  const monthly = monthlyMatch ? Number(monthlyMatch[1].replace(/\s+/g, "")) : null;
  const daily = dailyMatch ? Number(dailyMatch[1].replace(/\s+/g, "")) : null;
  if (unavailable || (monthly !== null && Number.isFinite(monthly)) || (daily !== null && Number.isFinite(daily)) || tariffMatch) {
    return {
      monthly: monthly !== null && Number.isFinite(monthly) ? monthly : null,
      daily: daily !== null && Number.isFinite(daily) ? daily : null,
      unavailable,
      tariff: tariffMatch ? Number(tariffMatch[1]) as TariffId : null,
    };
  }
  return null;
}

// Kortet beskriver enbart reserverade platser (ingen allmän parkering).
function isReservedOnlyPlace(place: ParkingPlace): boolean {
  const labels = place.mergedVariants;
  if (labels && labels.length > 0) return !labels.some((label) => normalize(label) === normalize(GENERAL_VARIANT));
  return RESERVED_LABEL_RE.test(normalize(`${place.name} ${place.typeLabel ?? ""}`));
}

function isResidentPermitPlace(place: ParkingPlace) {
  const permit = residentPermitOf(place.priceText);
  return !!permit && !permit.unavailable;
}

function officialDistrictOf(place: ParkingPlace) {
  return place.area.replace(/^stockholms stad\s*·\s*/i, "").trim() || place.area;
}

// Samma område förekommer med två skrivningar i källorna: "Stockholms stad ·
// Akalla" intill "Akalla", "Vasastan" intill "Vasastaden". Områdeslistan fick
// 40 sådana dubletter och den ena skrivningen dolde platserna med den andra.
const AREA_LABEL_ALIASES: Record<string, string> = { vasastan: "Vasastaden" };

function canonicalAreaLabel(area: string): string {
  const bare = (area ?? "").replace(/^\s*stockholms\s+stad\s*·\s*/i, "").replace(/\s*·\s*$/, "").trim();
  if (!bare) return (area ?? "").trim();
  return AREA_LABEL_ALIASES[normalize(bare)] ?? bare;
}

function formatFeeAmount(total: number) {
  const rounded = Math.round(total * 100) / 100;
  return `${rounded.toLocaleString(getLocale(), {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  })} kr`;
}



function toLocalDateTimeInput(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function navigationLinks(lat: number, lng: number) {
  const destination = encodeURIComponent(`${lat},${lng}`);
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving&dir_action=navigate`,
    apple: `https://maps.apple.com/?daddr=${destination}&dirflg=d`,
    waze: `https://waze.com/ul?ll=${destination}&navigate=yes`,
  };
}

function openExternalUrl(url: string) {
  // På webben en ny flik, i den inbyggda appen systemets webbläsare – så att appens
  // eget fönster inte kappas av Google Maps, Apple Maps eller Waze.
  void openNativeUrl(url);
}

function evConnectionGroups(type: string): EvConnectorFilter[] {
  const text = normalize(type);
  const groups = new Set<EvConnectorFilter>();
  if (text.includes("type 2")) groups.add("type2");
  if (text.includes("ccs")) groups.add("ccs");
  if (text.includes("chademo")) groups.add("chademo");
  if (text.includes("tesla")) groups.add("tesla");
  return [...groups];
}

function evMaxPower(place: ParkingPlace) {
  return (place.evConnections ?? []).reduce((max, connection) => Math.max(max, connection.powerKW || 0), 0);
}

function evOperatorForName(name: string): EvOperator | null {
  const text = normalize(name);
  if (text.includes("vattenfall") || text.includes("incharge")) return EV_OPERATOR_APPS.incharge;
  if (/(^|[^a-z])(e\.?on|edri)([^a-z]|$)/.test(text)) return EV_OPERATOR_APPS.edri;
  if (text.includes("circle k") || text.includes("circlek")) return EV_OPERATOR_APPS.circlek;
  if (/(^|[^a-z0-9])okq8([^a-z0-9]|$)/.test(text)) return EV_OPERATOR_APPS.okq8;
  if (/\brecharge\b/.test(text)) return EV_OPERATOR_APPS.recharge;
  if (/(^|[^a-z0-9])mer([^a-z0-9]|$)/.test(text)) return EV_OPERATOR_APPS.mer;
  if (text.includes("tesla")) return EV_OPERATOR_APPS.tesla;
  if (text.includes("ionity")) return EV_OPERATOR_APPS.ionity;
  if (text.includes("fastned")) return EV_OPERATOR_APPS.fastned;
  return null;
}



function placeColor(place: ParkingPlace) {
  if ((place.evSpaces ?? 0) > 0) return "#7c3aed";
  if ((place.disabledSpaces ?? 0) > 0) return "#2563eb";
  if ((place.mcSpaces ?? 0) > 0) return "#d97706";
  if (place.free) return "#16a36f";
  return isTariffId(place.tariff) ? TARIFFS[place.tariff].color : "#172536";
}

// Föreskrivna taxor beskrivs ibland med en hel mening i källan, t.ex.
// "Taxa enligt Stockholms stad: taxa 11: Vardagar utom vardag före sön- och helgdag … 13,75 kr/tim."
// I en listrad behövs bara beloppet, så det första kr/tim-priset plockas ut. Hela föreskriften
// står kvar oförkortad i platskortet.
const PRICE_IN_TEXT = /(\d{1,3}(?:[.,]\d{1,2})?)\s*kr\s*\/\s*tim/i;

function compactPriceText(text: string) {
  const normalized = enRuleToSv(text);
  const price = PRICE_IN_TEXT.exec(normalized);
  if (price) return `${price[1]} kr/tim`;
  if (normalized !== text) return normalized.length > 40 ? "Taxa enligt föreskrift" : normalized;
  return text.length > 40 ? "Taxa enligt föreskrift" : text;
}

// "Gratis nu" får bara stå ensam när platsen faktiskt är avgiftsfri. Ligger den
// i ett taxeområde (t.ex. Odenplansgaraget, taxa 3) måste taxat syns i samma
// ruta – gratis just nu beror på tidtabellen, inte på att platsen är gratis.
function freeNowLabel(place: ParkingPlace) {
  return isTariffId(place.tariff) ? `Taxa ${place.tariff} – just nu gratis` : "Gratis nu";
}

// Ett garage har alltid sin egen avgift. Taxeområdets taxa gäller gatuparkeringen
// runtom, och en gatuföreskrifts pris är gatans pris – aldrig garagets. Eget pris
// finns bara när källan som beskriver garaget själv anger ett belopp; annars står
// det "Pris ej verifierat", aldrig ett lånat gatupris.
function isGarageLikePlace(place: ParkingPlace): boolean {
  return place.kind === "garage" || isGarageName(place.name);
}

// Belopp som hör anläggningen självm, t.ex. "95 kr/tim" från ett garage.
// "Avgift enligt OpenStreetMap" utan siffra är inget belopp.
function garageOwnCharge(place: ParkingPlace): string | null {
  if (place.ownCharge) return place.ownCharge;
  // Gatuföreskrifter och taxecitat är gatans pris, aldrig garagets.
  if (place.source === "stockholm-open-data") return null;
  const text = (place.priceText ?? "").trim();
  if (!text || /pris osäkert|pris ej|ej verifierat|ej rapporterad|saknas/i.test(text)) return null;
  const charge = normalizeParkingCharge(text) ?? extractChargeAmount(text);
  return charge ?? null;
}

function hasGarageZonePriceOnly(place: ParkingPlace): boolean {
  if (!isGarageLikePlace(place)) return false;
  if (place.free) return false;
  if (/pris osäkert/i.test(place.priceText ?? "")) return false;
  return garageOwnCharge(place) === null;
}

// Timpris för sorteringen "Billigast" – dygn och månad räknas om till timme,
// och ett garage utan eget pris hamnar sist i stället för överst som 0 kr.
function hourlyAmountOf(place: ParkingPlace): number | null {
  if (place.free) return 0;
  // Ett garage räknas bara på sitt eget pris, en gatuparkering på sin egen text.
  const charge = isGarageLikePlace(place) ? garageOwnCharge(place) : normalizeParkingCharge(place.priceText ?? "");
  if (!charge) return null;
  const value = Number(/(\d{1,4}(?:[.,]\d{1,2})?)/.exec(charge)?.[1]?.replace(",", ".") ?? "");
  if (!Number.isFinite(value)) return null;
  if (/kr\s*\/\s*(dygn|dag)/i.test(charge)) return value / 24;
  // "26 kr/10 min" är ett minuterspris – räknas om till timme, aldrig 26 kr/tim.
  const perMinute = /kr\s*\/\s*(\d+)\s*min/i.exec(charge);
  if (perMinute) return (value * 60) / Number(perMinute[1]);
  if (/kr\s*\/\s*m[nå]nad/i.test(charge)) return value / 720;
  return value;
}

function placeTariffLabel(place: ParkingPlace) {
  // Garaget visas aldrig med en gatutaxa – antera sitt egna belopp eller "ej verifierat".
  if (isGarageLikePlace(place) && !place.free) {
    const charge = garageOwnCharge(place);
    if (charge) return compactPriceText(charge);
    if (/pris osäkert/i.test(place.priceText ?? "")) return "Pris osäkert";
    return "Pris ej verifierat";
  }
  if (hasGarageZonePriceOnly(place)) return "Pris ej verifierat";
  if (/pris osäkert/i.test(place.priceText)) return "Pris osäkert";
  if (/pris ej verifierat|pris saknas|pris ej rapporterat|laddkostnad ej rapporterad/i.test(place.priceText)) return "Pris ej verifierat";
  if (place.free) return "Avgiftsfri";
  if (isTariffId(place.tariff)) return `Taxa ${place.tariff}`;
  const compact = compactPriceText(place.priceText);
  // Ett OSM-citerat pris visas med källan även på kortet, så att kort och
  // detalj säger exakt samma sak om samma plats.
  if (/enligt openstreetmap/i.test(place.priceText) && compact !== place.priceText) return `${compact} (OSM)`;
  return compact;
}

// Etiketten beskriver i första hand vad platsen är. Ett garage med laddstolpar är
// fortfarande ett garage – laddningen visas som ett tillägg i stället.
function placeKindLabel(place: ParkingPlace) {
  // Gatladdning ska säga vad det är: gatuparkering med laddstolpe.
  if (isOnStreetCharging(place)) return "Gatuparkering · Laddplats";
  // "P1 Långtidsparkering" och "Arlanda P2" är parkeringsanläggningar med
  // laddstolpar – att bara säga "Laddplats" döljer vad platsen är.
  const base = isChargingFacility(place)
    ? (/\bp\s?\d\b|langtid|långtid|parkering|p-hus|garage|garaget/i.test(place.name) && !/^laddgata/i.test(place.name)
      ? "Laddplats på parkeringsanläggning"
      : "Laddplats")
    : place.kind === "garage"
    ? "Parkeringsgarage"
    : place.kind === "charger"
      ? "Laddplats"
      : place.kind === "surface"
        ? "Markparkering"
        : "Gatuparkering";
  // El, handikapp och MC är egenskaper hos platsen – de får aldrig ersätta
  // platstypen i etiketten, bara komplettera den.
  const amenity = (place.evSpaces ?? 0) > 0 && place.kind !== "charger"
    ? "Laddplats"
    : (place.disabledSpaces ?? 0) > 0
      ? "Rörelsehindrade"
      : (place.mcSpaces ?? 0) > 0
        ? "MC-parkering"
        : null;
  // "Laddplats · Laddplats" är ingen information – bara en dubblering av
  // basetiketten. Laddning som redan nämnts i basen ("Laddplats på
  // parkeringsanläggning") upprepas inte i sin korta form igen.
  if (!amenity || base.includes(amenity)) return base;
  return `${base} · ${amenity}`;
}

// Rubrik och underrad i listor. För gatuföreskrifter är gatunamnet det användaren söker –
// föreskriftstypen ("P-avgift endast besök") hör hemma på den mindre raden i stället
// för att tränga undan gatunamnet som rubrik.
// "Stockholms stad · Norrmalm · Stockholms stad · Norrmalm" blir en rad med
// varje del en gång – detsamma gäller adresser som redan innehåller området.
function joinLocation(parts: string[]): string {
  const seen: string[] = [];
  for (const part of parts) {
    for (const piece of part.split(" \u00b7 ").map((value) => value.trim()).filter(Boolean)) {
      const key = normalize(piece);
      if (key && !seen.some((existing) => normalize(existing) === key)) seen.push(piece);
    }
  }
  return seen.join(" \u00b7 ");
}

function placeListCopy(place: ParkingPlace) {
  const street = place.address.trim();
  // En del officiella rader har ingen gatadress alls – "adressen" är i stället en
  // beskrivning av platstypen ("Reserverad p-plats rörelsehindrad"). Sånt hör
  // inte till i platsraden på kortet, som ska säga var parkeringen ligger.
  const hasUsefulAddress = street.length > 0
    && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(street)
    && !/^(adress saknas|address missing|unknown address)$/i.test(street)
    && !/^(reserverad|avgiftsfri parkering|allmän parkering|rörelsehindrad|handikappplats)/i.test(street);
  const isStreetAddress = hasUsefulAddress;
  const isOfficialRule = place.source === "stockholm-open-data";
  const rawName = place.name.trim();
  const isDataJunkName = /^(typ\s*2(?:\s*uttag)?|type\s*2(?:\s*outlet)?|adress saknas|address missing)$/i.test(rawName);
  const heading = isDataJunkName ? (place.kind === "garage" ? "Parkeringsgarage" : "Laddstation") : rawName;
  const location = hasUsefulAddress ? street : place.area;
  // typeLabel kan vara en beskrivning av platstypen ("Reserverad p-plats
  // rörelsehindrad") – den hör hemma i typraden, inte i platsraden på kortet.
  const typeLabel = place.typeLabel && !/^(reserverad|avgiftsfri parkering|allmän parkering|rörelsehindrad|handikappplats)/i.test(place.typeLabel)
    ? place.typeLabel
    : null;
  if (isStreetAddress && (isOfficialRule || rawName === street)) {
    return {
      heading: street,
      detail: typeLabel ?? (isOfficialRule ? place.area : joinLocation([street, place.area])),
    };
  }
  // Namnlösa generiska kort ("Parkering", "Laddstation", "Parkering Stockholm")
  // visar adressen som rubrik när källan har en riktig adress – kortet får en
  // verklig identitet i stället för ett generiskt namn.
  const normalizedHeading = normalize(rawName);
  const isGenericName = GENERIC_PLACE_NAMES.has(normalizedHeading)
    || /^(laddplats|parkeringsplats|parkering|laddstation)(\s|$)/.test(normalizedHeading);
  if (isGenericName && hasUsefulAddress && rawName !== street) {
    return { heading: street, detail: typeLabel ?? place.area };
  }
  return { heading, detail: joinLocation([location, place.area].filter((part) => part && part !== heading)) };
}

function formatClock(date: Date) {
  return date.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(ms: number) {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} tim`;
  return `${hours} tim ${minutes} min`;
}



// Gratis just nu = uttryckligen avgiftsfri, eller en taxa som kostar 0 kr vid den här tiden.
function isFreeNow(place: ParkingPlace, priceByTariff: Map<TariffId, number>) {
  if (place.free) return true;
  // Citytaxan gäller gatuparkering. Ett garage (eller en laddplats) blir aldrig
  // "just nu gratis" för att gatutaxan råkar vara 0 vid den här tiden.
  if (place.kind === "garage" || place.kind === "charger" || isGarageName(place.name)) return false;
  return isTariffId(place.tariff) && priceByTariff.get(place.tariff) === 0;
}

// Svensk parkeringsskiva som ikon: blå skiva med ankomstfönster och P. En klocka säger
// "tid", men skivan är den symbol föraren känner igen vid P-skiveknappen.
// Teckenförklaringen på kartan använder samma bokstäver som markörerna.
const MAP_LEGEND = [
  { letter: "P", label: "Gata", color: "#172536" },
  { letter: "G", label: "Garage", color: "#16a36f" },
  { letter: "E", label: "Elbil", color: "#7c3aed" },
  { letter: "H", label: "Handikapp", color: "#2563eb" },
  { letter: "M", label: "MC", color: "#d97706" },
];

function ParkingDiscIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="4.4" y="1.4" width="15.2" height="21.2" rx="2.6" fill="#1d64c4" />
      <path d="M10 2.7h4l-2 4z" fill="#ffffff" />
      <path d="M7.4 13a4.6 4.6 0 0 1 9.2 0z" fill="#f4f7fb" />
      <circle cx="12" cy="11.4" r="0.9" fill="#1d64c4" />
      <rect x="7.6" y="15" width="8.8" height="6" rx="1.5" fill="#ffffff" />
      <text x="12" y="19.9" textAnchor="middle" fontSize="6.1" fontWeight="700" fill="#1d64c4" fontFamily="Verdana, Arial, sans-serif">P</text>
    </svg>
  );
}

function parkingIcon(place: ParkingPlace, selected: boolean) {
  const isEv = (place.evSpaces ?? 0) > 0;
  const isDisabled = (place.disabledSpaces ?? 0) > 0;
  const isMc = (place.mcSpaces ?? 0) > 0;
  const color = placeColor(place);
  const letter = isEv ? "E" : isDisabled ? "H" : isMc ? "M" : place.free ? "G" : place.kind === "garage" ? "G" : "P";
  // MapLibre-markör: samma HTML som förut, elementet byggs av anroparen.
  return {
    className: "parking-marker-wrap",
    html: `<div class="parking-marker${selected ? " is-selected" : ""}" style="--marker-color:${color}"><span>${letter}</span></div>`,
  };
}

// Operatörsnamn ensamma är ingen platsidentitet (OpenChargeMap/EON-lådor).
const OPERATOR_NAME_RE = /^(e ?on|e on|elon|circular|fortum|wallbox|ibil|recharge|tango|add ?enova|vattenfall|circle k|preem|st ?1|ingo|shell|turboelectric|laddinfra|q ?park|nio|mer|aurora)\b.*$/;

const GENERIC_PLACE_NAMES = new Set([
  "parkering", "markparkering", "gatuparkering", "parkeringsgarage", "laddstation",
  "mc-parkering", "parkering for rorelsehindrade", "parkering för rörelsehindrade",
  "parkering stockholm", "stockholm parkering", "fetch",
]);

// Stockholms kända garage – namn som inte innehåller ordet "garage" men ändå är
// ett parkeringshus. Post med sådant namn är aldrig "Gata", heller inte om
// källan felklassat den som yta.
const KNOWN_GARAGE_NAMES = ["parkaden", "nk parkering", "parkering nk", "norra latin", "kungsbron"];
const GARAGE_NAME_RE = /(p-hus|p-huset|parkeringshus|garage|q-park|opark|moodyn|mkge|citygaraget)/i;

function isGarageName(name: string | undefined | null): boolean {
  const n = normalize(name ?? "");
  if (!n) return false;
  if (GARAGE_NAME_RE.test(n)) return true;
  return KNOWN_GARAGE_NAMES.some((garage) => n === garage || n.includes(` ${garage}`) || n.startsWith(`${garage} `) || n.includes(garage));
}

// ===== Datastädning =====
// Testposter, trasig teckenkod, versaldubbletter och platser utanför Storstockholm
// filtreras bort så att listan aldrig visar skräp. Städningen rör aldrig priser,
// taxor eller avgiftsfri status – den kan bara ta bort, aldrig påhitta.

const STOCKHOLM_DATA_BOUNDS = { minLat: 58.8, maxLat: 59.8, minLng: 17.5, maxLng: 19.1 };

function decodeTextEntities(text: string) {
  return (text ?? "")
    // Vissa källor returnerar "&" som "U+0026" följt av resten av entiteten.
    .replace(/U\+0026/gi, "&")
    .replace(/&#x([0-9a-f]{2,4});/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d{1,4});/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function collapseDoubledNumber(text: string) {
  return (text ?? "").replace(/(\b\d{1,4}\b)(?:\s+\1)+/g, "$1");
}

function isCoordinateAddress(address: string) {
  return /^[-\d.]+,\s*[-\d.]+$/.test((address ?? "").trim());
}

// "Klara Östra Kyrkogata 4", "Mäster Samuelsgatan 61" – ett namn som i praktiken
// är en adress (kommun, koordinat eller lista med kommentarer räknas inte).
function isAddressLikeText(value: string): boolean {
  const text = (value ?? "").trim();
  if (!text || isCoordinateAddress(text)) return false;
  if (/[(),;]/.test(text)) return false;
  return /\s\d{1,4}[a-z]?(\s|$)/i.test(text);
}

// Riktnings- och lägesord som "P-hus, mitt" eller "västra" säger en chaufför
// ingenting om platsen och får ett garage att se ut som flera.
const NAME_SUFFIX_RE = /,\s*(mitt|mitten|v[aä]stra|[öo]stra|norra|södra|vanling|port|portal)\b[^,]*$/i;

function cleanPlaceName(name: string) {
  const collapsed = collapseDoubledNumber(decodeTextEntities(name));
  const stripped = collapsed.replace(NAME_SUFFIX_RE, "").trim();
  return stripped.length >= 4 ? stripped : collapsed;
}

function isAllCapsText(text: string) {
  return !!text && text === text.toLocaleUpperCase("sv") && text !== text.toLocaleLowerCase("sv");
}

function titleCaseArea(text: string) {
  // Även delar bakom bindestreck får stor bokstav – "STOCKHOLM-ARLANDA" är
  // "Stockholm-Arlanda", inte "Stockholm-arlanda".
  return text.toLocaleLowerCase("sv").split(/([\s\-/]+)/)
    .map((piece, index) => (index % 2 === 0 ? piece.charAt(0).toLocaleUpperCase("sv") + piece.slice(1) : piece))
    .join("");
}

// Platser utan egen identitet: ett allmänt ord som namn och en adress som
// bara är koordinaten, områdesnamnet eller "Adress saknas". Sådana kort sägs
// hellre inte alls i rikslistan, men de är verklig parkering i ett område
// användaren uttryckligen har hämtat (Märsta, Arlanda …) – där visas de.
function isAnonymousPlace(place: ParkingPlace): boolean {
  const name = normalize(place.name);
  // "E.ON Stockholm" med adress "Stockholm" är ett operatörskort utan plats.
  const genericName = GENERIC_PLACE_NAMES.has(name)
    || OPERATOR_NAME_RE.test(name)
    || /^(laddplats|laddgata|parkeringsplats|parkering|laddstation)(\s|$)/.test(name);
  const addressless = isCoordinateAddress(place.address)
    || !place.address?.trim()
    || /^(adress saknas|address missing|unknown address)$/i.test(place.address.trim())
    || normalize(place.address) === normalize(place.area);
  return genericName && addressless;
}

function isHardJunkRecord(place: ParkingPlace): boolean {
  const name = normalize(place.name);
  // Testposter från källorna ska aldrig visas – även när källan skiljer med
  // skiljetecken ("TEST, Skeppsbron", "TEST-Skeppsbron").
  if (/(^|[^a-z])test([^a-z]|$)/.test(name) || name.includes("epspot")) return true;
  // Ett namn som bara är en knappetikett ("Hämta" → "Fetch") är ingen plats – det kommer från en
  // felinläst källpost, inte från en parkering.
  if (/^(hämta|fetch)$/.test(name)) return true;
  // Personal-/anställningsparkering är inte allmän parkering.
  if (/\bstaff parking\b|\bpersonalparkering\b/.test(name)) return true;
  // Appen gäller Storstockholm – poster utanför regionen (Malmö, Nyköping, Nässjö …) hör inte hemma,
  // vare sig koordinaten eller områdesnamnet pekar utanför.
  if (place.lat < STOCKHOLM_DATA_BOUNDS.minLat || place.lat > STOCKHOLM_DATA_BOUNDS.maxLat
    || place.lng < STOCKHOLM_DATA_BOUNDS.minLng || place.lng > STOCKHOLM_DATA_BOUNDS.maxLng) return true;
  if (["malmo", "nykoping", "nassjo"].includes(normalize(place.area))) return true;
  return false;
}

// Testposter och poster utanför Storstockholm är alltid skräp; anonyma kort
// (isAnonymousPlace) får finnas med i en uttryckligen hämtad kartvy.
// En laddstationsanläggning från laddnäten (OCM/NOBIL) är inte gatuparkering
// även om den står på en parkeringsyta eller heter "…P-plats".
function isChargingFacility(place: ParkingPlace): boolean {
  if (place.kind === "charger") return true;
  // Bär posten ett garagenamn är den en laddplats i ett garage – då står den
  // som garage, inte som gatuparkering.
  if (place.kind === "garage" || isGarageName(place.name)) return false;
  // Open Charge Map och NOBIL är laddnät: varje post därifrån är en laddplats,
  // även med flera laddpunkter, och aldrig gatuparkering.
  return place.source === "ocm" || place.source === "nobil";
}

function isStreetParkingPlace(place: ParkingPlace): boolean {
  if (isChargingFacility(place)) return false;
  return (place.kind === "street" || place.kind === "surface") && !isGarageName(place.name);
}

// NOBIL:s och Open Charge Map:s namn på Stockholms gatladdning är
// "Laddgata <gata>" – platserna ligger i gatubilden, inte på ett stängt
// parkeringsområde. Identiteten sitter i namnet, så den måste inte ens en
// felaktig sammanslagning med ett garage kunna göra om kortet till ett
// "Parkeringsgarage": en Laddgata är gatuparkering med laddstolpe, aldrig ett
// garage, och räknas i Gata + Elbil.
function isStreetChargingName(name: string | undefined | null): boolean {
  const value = (name ?? "").trim();
  // "Laddgata Väpnargatan" och "Vattenfall InCharge Laddgata" är stadens
  // gatuprodukt – ordet måste stå fritt, men inte nödvändigtvis först.
  return (/(?:^|[^\p{L}])laddgata(?![\p{L}])/iu.test(value) || /^laddgatan\b/i.test(value)) && !isGarageName(value);
}

function isOnStreetCharging(place: ParkingPlace): boolean {
  if (!isStreetChargingName(place.name)) return false;
  return (place.evSpaces ?? 0) > 0 || isChargingFacility(place);
}

// Källorna har skräp i både namn och adress: "Laddgata Hälsingegatan #1",
// "Laddkoll- Riddargatan" och "Hälsingegatan 21, 113 31 Stockholm, Sweden".
// Fjärdens formulering städas – aldrig platsnamnet i sig.
function cleanChargerName(value: string | undefined): string {
  const raw = decodeTextEntities((value ?? "").trim());
  if (!raw) return "";
  const cleaned = raw
    // Entiteterna är redan lästa, så kvarvarande "#" är ett käll-id: "Laddgata
    // Hälsingegatan #1", "Laddgata Tulegatan#1". Aldrig ett namn med minsiffra.
    .replace(/\s*#\s*\d{1,4}\b/gu, " ")
    // Stockholms stad förser ofta anläggningsnumret med i namnfältet
    // ("Viking P-Hus 101710", "Ekebergabacken, Garage 104514"). Numret är ett
    // register-id, det står redan som "Anläggning N" i detaljen – bort ur titeln.
    .replace(/[,;\s]+\d{5,6}\s*$/u, "")
    // Skiljetecknet före ("…, Garage") visar att ordet är en fältetikett, inte en
    // del av namnet – "Viking P-Hus" och "Åsgärdet Garage" behåller sitt.
    .replace(/([\p{L}\p{N}])[-\u2013]\s+(?=[A-Z\u00c5\u00c4\u00d6])/gu, "$1 ")
    // Källfältet kan ha ett postnummer-liknande suffix efter ett tankstreck:
    // "Bromstensvägen 30 - 10-Spånga". Orten finns redan i kortet, så suffixet tas bort.
    .replace(/\s+[-\u2013]\s+\d{1,4}-\p{L}[\p{L}\s]*$/u, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned.length >= 3 ? cleaned : raw;
}

function cleanChargerAddress(value: string | undefined): string {
  const text = (value ?? "").trim();
  if (!text) return "";
  const cleaned = text
    .replace(/,\s*(Sweden|Sverige)\s*$/i, "")
    .replace(/[,\s]+\d{3}\s?\d{2}[,\s]+[^,]*$/u, "")
    .replace(/[,;\s]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned.length >= 3 ? cleaned : text;
}

// Stadens register har två stavningar för backen i Östberga – samma sträcka
// (identiska koordinater i LTFR_P_TILLATEN) får aldrig bli två gratiskort.
const STREET_NAME_ALIASES: Array<[RegExp, string]> = [
  [/^Österbergabackarna$/i, "Östbergabackarna"],
];

// Avstånd mellan två ord, avklippt vid 3 (mer är inte ett stavfel).
function editDistanceCapped(first: string, second: string, cap = 3): number {
  if (Math.abs(first.length - second.length) > cap) return cap + 1;
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let i = 1; i <= first.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= second.length; j += 1) {
      const cost = first[i - 1] === second[j - 1] ? 0 : 1;
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > cap) return cap + 1;
    previous = current;
  }
  return previous[second.length];
}

// Jämför namn som stavats olika: små bokstäver, borttagna ackcenter och bindestreck
// bort – "Österbergabackarna" och "Östbergabackarna" blir nästan lika.
function spellingKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function canonicalStreetName(value: string | undefined): string {
  const text = (value ?? "").trim();
  const hit = STREET_NAME_ALIASES.find(([pattern]) => pattern.test(text));
  return hit ? hit[1] : text;
}

// Stadens register kan ha samma gata i två stavningar ("Österbergabackarna" för
// backen som heter Östbergabackarna). Samma koordinater och ett namn som skiljer
// sig med ett tecken är samma gata: kortet får den stavning som står oftast i
// registret, och den andra stavningen blir sökord så att felstavningen ändå
// träffar. Inget slås ihop som inte ligger på samma ställe – andra gator rörs inte.
function canonicaliseStreetSpellings(places: ParkingPlace[]): ParkingPlace[] {
  const cells = new Map<string, number[]>();
  const cellOf = (value: number) => Math.round(value * 1000);
  // Hur ofta en stavning förekommer i hela materialet. Valet av rätt namn görs
  // globalt – i en enskild cell kan felstavningen råka ha flest rader.
  const frequency = new Map<string, number>();
  places.forEach((place, index) => {
    const name = (place.name ?? "").trim();
    if (name.length < 8) return;
    if (place.kind !== "street" && place.source !== "stockholm-open-data") return;
    const key = spellingKey(name);
    frequency.set(key, (frequency.get(key) ?? 0) + 1);
    const cell = `${cellOf(place.lat)}:${cellOf(place.lng)}`;
    const bucket = cells.get(cell);
    if (bucket) bucket.push(index); else cells.set(cell, [index]);
  });
  const canonical = new Map<number, { name: string; alt: string }>();
  cells.forEach((indexes) => {
    if (indexes.length < 2) return;
    const bySpelling = new Map<string, { count: number; name: string }>();
    indexes.forEach((index) => {
      const name = (places[index].name ?? "").trim();
      const key = spellingKey(name);
      const known = bySpelling.get(key);
      if (known) known.count += 1; else bySpelling.set(key, { count: 1, name });
    });
    const variants = [...bySpelling.values()];
    if (variants.length < 2) return;
    variants.sort((first, second) =>
      (frequency.get(spellingKey(second.name)) ?? 0) - (frequency.get(spellingKey(first.name)) ?? 0)
      || second.count - first.count
      || (first.name < second.name ? -1 : 1));
    const [winner, ...losers] = variants;
    losers.forEach((loser) => {
      if (editDistanceCapped(spellingKey(winner.name), spellingKey(loser.name), 2) > 2) return;
      indexes.forEach((index) => {
        if ((places[index].name ?? "").trim() === loser.name) canonical.set(index, { name: winner.name, alt: loser.name });
      });
    });
  });
  if (canonical.size === 0) return places;
  return places.map((place, index) => {
    const hit = canonical.get(index);
    if (!hit) return place;
    const address = (place.address ?? "").trim();
    return {
      ...place,
      name: hit.name,
      address: spellingKey(address) === spellingKey(hit.alt) ? hit.name : address,
      searchTerms: [place.searchTerms, hit.alt].filter(Boolean).join(" "),
    };
  });
}

// Ortnamn åtnjutna för sig är ingen adress: "Max Solna Parkering / Stockholm"
// är ett kort utan plats. Sådana kort (och privata föreningars garage) är
// verkliga men ska aldrig toppa ett filter – de sorteras sist.
const CITY_ONLY_NAMES = new Set([
  "stockholm", "stockholms stad", "solna", "tacby", "taeby", "danderyd", "sundbyberg",
  "jarfalla", "huddinge", "skarpnack", "arlanda", "sigtuna", "uppsala",
]);

function isCityOnlyAddress(place: ParkingPlace): boolean {
  const raw = (place.address ?? "").trim();
  if (!raw || isCoordinateAddress(raw)) return true;
  if (/^(adress saknas|address missing|unknown address)$/i.test(raw)) return true;
  const segments = raw.split(" \u00b7 ").map((part) => part.trim()).filter(Boolean);
  if (segments.length === 0) return true;
  return segments.every((segment) => {
    const key = normalize(segment);
    return CITY_ONLY_NAMES.has(key) || key === normalize(place.area) || key === "stockholm";
  });
}

// Bostadsrättsföreningar, kund- och gästparkering är inte allmän parkering.
const PRIVATE_PLACE_RE = /\bb[f]rf\b|bostadsratts|fastighetsforening|kundparkering|gastparkering|besoksport|leverantor/i;

function isPrivateResidentPlace(place: ParkingPlace): boolean {
  return PRIVATE_PLACE_RE.test(normalize(`${place.name} ${place.typeLabel ?? ""} ${place.operator ?? ""}`));
}

// Kort som inte kan verifieras som en allmän plats: bara ort som adress, eller
// privat karaktär. De döljs inte – de får bara inte toppa listan.
function isUnverifiableTopPlace(place: ParkingPlace): boolean {
  return isPrivateResidentPlace(place) || (isCityOnlyAddress(place) && place.source !== "stockholm-open-data");
}

function isJunkRecord(place: ParkingPlace): boolean {
  return isHardJunkRecord(place) || isAnonymousPlace(place) || isAddresslessOperatorRecord(place);
}

// "E.ON / Stockholm · Stockholm" är en leverantörspost, ingen plats: namnet är
// ett operatörsnamn och adressen är bara orten/området upprepad.
function isAddresslessOperatorRecord(place: ParkingPlace): boolean {
  if (!OPERATOR_NAME_RE.test(normalize(place.name))) return false;
  const parts = normalize(place.address ?? "").split(" · ").map((part) => part.trim()).filter(Boolean);
  const area = normalize(place.area ?? "").split(" · ").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return true;
  return parts.every((part) => area.includes(part) || part === "stockholm" || part === "stockholms stad");
}

function cleanParkingPlaces(places: ParkingPlace[]): ParkingPlace[] {
  const cleaned = places.map((place) => {
    // En återvändande besökare kan ha platser sparade från en tidigare tolkning.
    // Laddnätets och stadens poster städas därför om här, så att ett gammalt
    // cachekort aldrig visar "Laddgata Hälsingegatan #1" eller "Viking P-Hus 101710".
    if (place.source === "nobil" || place.source === "ocm" || place.source === "api") {
      const displayName = cleanChargerName(place.name);
      const displayAddress = cleanChargerAddress(place.address);
      if (displayName !== place.name || displayAddress !== place.address) {
        place = { ...place, name: displayName || place.name, address: displayAddress || place.address };
      }
    }
    // Källans platstyp "P Avgift, boende" är samma regel som "P-avgift, endast
    // besök" – två skrivsätt får korten att se ut som olika platser.
    // P1-anläggningen heter samma sak i alla källor: platsbeskrivningen ("vid E4 …") hör inte till namnet.
    let name = cleanPlaceName(place.name)
      .replace(/\bP[- ]?Avgift\b/gi, "P-avgift")
      .replace(/^p1 långtidsparkering\s+(?:at|vid)\s.*$/i, "P1 Långtidsparkering")
      .replace(/^långtidsparkering p1$/i, "P1 Långtidsparkering");
    const address = collapseDoubledNumber(decodeTextEntities(place.address));
    let area = decodeTextEntities(place.area);
    if (isAllCapsText(area)) area = titleCaseArea(area);
    if (normalize(area) === "taby") area = "Täby";
    let next = name === place.name && address === place.address && area === place.area
      ? place
      : { ...place, name, address, area };
    // Engelska regelrester från källan svenskställs (SV-läget visar aldrig
    // "3-hour limit"; EN-läget översätter i efterhand som vanligt).
    if (next.typeLabel) {
      const typeLabel = cleanPlaceName(next.typeLabel).replace(/\bP[- ]?Avgift\b/gi, "P-avgift");
      if (typeLabel !== next.typeLabel) next = { ...next, typeLabel };
    }
    // Källans eget belopp för den här anläggningen sparas, så att en senare
    // sammanslagning med en gatuföreskrift inte kan byta ut garagets pris.
    // Ett sparat belopp från en äldre tolkning (cachat kort) ersätts när källtexten
    // ger ett annat belopp – "500 kr/månad" från "3 500 kr/månad" ska inte finnas kvar.
    if (next.source !== "stockholm-open-data") {
      const own = normalizeParkingCharge(next.priceText ?? "") ?? extractChargeAmount(next.priceText ?? "");
      if (own && own !== next.ownCharge) next = { ...next, ownCharge: own };
    }
    if (next.note && next.note !== enRuleToSv(next.note)) next = { ...next, note: enRuleToSv(next.note) };
    if (next.typeLabel && next.typeLabel !== enRuleToSv(next.typeLabel)) next = { ...next, typeLabel: enRuleToSv(next.typeLabel) };
    if (next.serviceText && next.serviceText !== enRuleToSv(next.serviceText)) next = { ...next, serviceText: enRuleToSv(next.serviceText) };
    // En laddstationsnod som bär ett garagenamn ("Helio Slussen P-garage",
    // "Q-Park Citygaraget") är en laddplats i ett garage – inte en egen typ.
    if (next.kind === "charger" && isGarageName(next.name)) next = { ...next, kind: "garage" };
    // Långtids- och besöksparkering med laddstolpar ("P1 Långtidsparkering") är
    // parkering yte – laddningen är en egenskap, inte en egen platstyp.
    else if (next.kind === "charger" && /langtid|longtid|långtid|longterm|p-hus/i.test(next.name) && /parkering|p-hus|plats/i.test(next.name) && !/laddplats|laddst\s*/i.test(next.name)) next = { ...next, kind: "surface" };
    // Ett garage med bara områdets gatutaxa kan inte låna den som sitt eget
    // pris – kortet säger "Pris ej verifierat" och taxan flyttar till notisen.
    if (hasGarageZonePriceOnly(next)) {
      next = {
        ...next,
        priceText: "Pris ej verifierat",
        note: `${(next.note ?? "").trim()} ${isTariffId(next.tariff)
          ? `Taxa ${next.tariff} gäller för gatuparkeringen i området – garaget har en egen avgift som källan inte uppger.`
          : "Taxan för området gäller gatuparkeringen runtom – garaget har en egen avgift som källan inte uppger."}`.trim(),
      };
    }
    // Ett garage kan inte stå som gratis medan det ligger i ett avgiftsbelagt
    // taxeområde – motsegande uppgifter blir "Pris osäkert" med taxan förklarad,
    // aldrig ett "Gratis nu"-löfte om något betalt.
    if ((next.kind === "garage" || isGarageName(next.name)) && next.free && isTariffId(next.tariff)) {
      next = {
        ...next,
        free: false,
        priceText: `Pris osäkert – gratisuppgift mot taxa ${next.tariff}`,
        note: `${(next.note ?? "").trim()} Källan uppger gratis, men platsen ligger i taxeområde ${next.tariff} med avgift – skylten på platsen gäller.`.trim(),
      };
    }
    return next;
  });
  // Skrivs namnet redan i normal skrift någonstans tar vi bort VERSAL-versionen.
  const normalNames = new Set<string>();
  cleaned.forEach((place) => {
    if (!isAllCapsText(place.name)) normalNames.add(normalize(place.name));
  });
  return cleaned.filter((place) => !isJunkRecord(place)
    && !(isAllCapsText(place.name) && normalNames.has(normalize(place.name))));
}

// Lägre siffra = viktigare markör. Används för att begränsa antalet markörer när
// källorna bidrar med tusentals anonyma gatuparkeringsrader.
// Ord som i sig inte säger vilken plats användaren menar – en sökning gjord på
// sådana ord är en lista, inte en namnträff, och ska inte sorteras på avstånd.
const GENERIC_SEARCH_WORDS = new Set(["parkering", "parkeringar", "parkeringsplatser", "garage", "garageparkering", "gata", "gator", "gatuparkering", "gatumiljo", "gatur", "stockholm", "stockholms", "stockholmsomradet", "city", "centrala", "centralen", "p", "p0", "platser", "plats", "avgift", "avgifter", "allmant", "allmanna", "parkera", "bil", "bilar"]);

function isGenericSearchPhrase(value: string): boolean {
  const tokens = value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((token) => GENERIC_SEARCH_WORDS.has(token));
}

function markerPriority(place: ParkingPlace) {
  if (place.source === "local") return 0;
  if (place.kind === "garage") return 1;
  // Laddstationsnoder är många och tättsidda – de ritas först när Elbil är valt
  // (eller kartan är inzoomad), inte som en lila hop på every vy.
  if (place.kind === "charger") return 4;
  // Enskilda föreskriftsrader beskriver korta gatusnuttar och blir för många att visa
  // i utzoomat läge – de är fullt synliga från zoom 14 och i alla aktiva filter.
  if (place.source !== "stockholm-open-data" && !GENERIC_PLACE_NAMES.has(normalize(place.name)) && place.name.length > 3) return 2;
  return 3;
}

function userIcon() {
  return {
    className: "user-marker-wrap",
    html: '<div class="user-marker"><div></div></div>',
  };
}

// Körlägets zoom ("höjden") sparas så att den ligger kvar tills användaren ändrar den själv.
const DRIVING_ZOOM_KEY = "parksthlm-driving-zoom";
const DEFAULT_DRIVING_ZOOM = 17;

function readDrivingZoom() {
  const stored = Number(localStorage.getItem(DRIVING_ZOOM_KEY));
  return Number.isFinite(stored) && stored >= 10 && stored <= 19 ? stored : DEFAULT_DRIVING_ZOOM;
}

// Bäring i grader (0 = norr, medurs) mellan två positioner. Används när GPS:en inte
// rapporterar någon heading – då räknas riktningen fram från rörelsen i stället.
function bearingBetween(from: LatLng, to: LatLng) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const toDeg = (value: number) => (value * 180) / Math.PI;
  const dLng = toRad(to[1] - from[1]);
  const lat1 = toRad(from[0]);
  const lat2 = toRad(to[0]);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Modern bilmarkör för körläget: en blå badge med vit bil i fågelperspektiv som pekar
// uppåt, roterad med --car-heading så nosen alltid visar färdriktningen. Hela märket
// roteras (inte bara bilen) så att även noskilen följer med.
const DRIVING_CAR_GLYPH = `<svg class="driving-car-glyph" viewBox="0 0 32 48" aria-hidden="true"><g fill="currentColor"><rect x="6" y="3" width="20" height="42" rx="7"/><rect x="6" y="3" width="20" height="42" rx="7" fill="none" stroke="rgba(0,0,0,0.18)" stroke-width="1"/></g><g fill="#1266ee"><rect x="10" y="14" width="12" height="7" rx="2"/><rect x="10.5" y="26" width="11" height="6" rx="2"/></g><g fill="#0b3f9e" opacity="0.55"><rect x="10" y="14" width="12" height="2.4" rx="1.2"/></g></svg>`;

function drivingCarIcon(heading: number) {
  const safeHeading = Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : 0;
  return {
    className: "driving-car-wrap",
    html: `<div class="driving-car-marker" style="--car-heading:${safeHeading.toFixed(1)}deg"><span class="driving-car-halo"></span><span class="driving-car-nose"></span><span class="driving-car-body">${DRIVING_CAR_GLYPH}</span></div>`,
  };
}

function formatDistance(km: number) {
  if (km < 1) return `${Math.max(20, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toFixed(1).replace(".", ",")} km`;
}

// Bilen ritas som en riktig bil (lucides "car", samma form som ikonerna i gränssnittet)
// i stället för en emoji – emojin blev en vit klump när den färgades om i liten storlek.
const PARKED_CAR_GLYPH = `<svg class="parked-car-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>`;

// Den parkerade bilen ska gå att hitta direkt i ett hav av blå P-markörer. Därför egen
// färg (amber) i stället för kartans blå, större ring, mjuk glöd runt om och en etikett
// med avståndet från dig. Se .parked-car-marker i index.css – storlek och ankarpunkt
// (nålen längst ner) hänger ihop med måtten där.
// Kan webbläsaren rita kartan alls? Avgörandet görs en gång, inte per render.
function mapCanvasSupported() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2"));
  } catch {
    return false;
  }
}

function parkedCarIcon(distanceLabel?: string) {
  return {
    className: "parked-car-marker-wrap",
    html: `<div class="parked-car-marker">
      <span class="parked-car-glow"></span>
      <span class="parked-car-pin">${PARKED_CAR_GLYPH}</span>
      <b>MIN BIL${distanceLabel ? `<em>${escapeHtml(distanceLabel)}</em>` : ""}</b>
    </div>`,
  };
}

function formatRouteDistance(meters: number) {
  return meters < 1000 ? `${Math.max(10, Math.round(meters / 10) * 10)} m` : `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

// Märkesloggor (Google Maps / Waze) så att man känner igen apparna i valet. Banor från Simple Icons (CC0).
function GoogleMapsLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#FBBC04" d="M19.527 4.799c1.212 2.608.937 5.678-.405 8.173-1.101 2.047-2.744 3.74-4.098 5.614-.619.858-1.244 1.75-1.669 2.727-.141.325-.263.658-.383.992-.121.333-.224.673-.34 1.008-.109.314-.236.684-.627.687h-.007c-.466-.001-.579-.53-.695-.887-.284-.874-.581-1.713-1.019-2.525-.51-.944-1.145-1.817-1.79-2.671L19.527 4.799z" />
      <path fill="#34A853" d="M8.545 7.705l-3.959 4.707c.724 1.54 1.821 2.863 2.871 4.18.247.31.494.622.737.936l4.984-5.925-.029.01c-1.741.601-3.691-.291-4.392-1.987a3.377 3.377 0 0 1-.209-.716c-.063-.437-.077-.761-.004-1.198l.001-.007z" />
      <path fill="#1A73E8" d="M5.492 3.149l-.003.004c-1.947 2.466-2.281 5.88-1.117 8.77l4.785-5.689-.058-.05-3.607-3.035z" />
      <path fill="#EA4335" d="M14.661.436l-3.838 4.563a.295.295 0 0 1 .027-.01c1.6-.551 3.403.15 4.22 1.626.176.319.323.683.377 1.045.068.446.085.773.012 1.22l-.003.016 3.836-4.561A8.382 8.382 0 0 0 14.67.439l-.009-.003z" />
      <path fill="#4285F4" d="M9.466 5.868L14.162.285l-.047-.012A8.31 8.31 0 0 0 11.986 0a8.439 8.439 0 0 0-6.169 2.766l-.016.018 3.665 3.084z" />
    </svg>
  );
}

function AppleMapsLogo() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <defs><clipPath id="am-clip"><rect width="100" height="100" rx="22" /></clipPath></defs>
      <g clipPath="url(#am-clip)">
        <rect width="100" height="100" fill="#f2efe6" />
        <path d="M0 0h58L0 62z" fill="#a8dd8f" />
        <path d="M100 38v62H34z" fill="#7cc4f2" />
        <path d="M-5 78L78-5l12 12L7 90z" fill="#fff" />
        <path d="M18 100L100 18v10L28 100z" fill="#f7c948" />
        <path d="M52 22l22 54-22-12-22 12z" fill="#1c8af7" stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

function WazeLogo() {
  return <img src={wazeLogo} alt="" width={58} height={58} draggable={false} />;
}

function navigationInstruction(type?: string, modifier?: string, name?: string, exit?: number) {
  const road = name ? ` på ${name}` : "";
  const direction = modifier === "left" ? "vänster" : modifier === "right" ? "höger" : modifier === "slight left" ? "svagt vänster" : modifier === "slight right" ? "svagt höger" : modifier === "sharp left" ? "skarpt vänster" : modifier === "sharp right" ? "skarpt höger" : "rakt fram";
  if (type === "depart") return name ? `Kör ut på ${name}` : "Starta körningen";
  if (type === "arrive") return "Du är framme vid parkeringen";
  if (type === "roundabout" || type === "rotary") return exit ? `Ta avfart ${exit} i rondellen${road}` : `Kör in i rondellen${road}`;
  if (type === "merge") return `Foga in${road}`;
  if (type === "fork") return `Håll ${direction}${road}`;
  if (type === "continue" || type === "new name") return name ? `Fortsätt på ${name}` : "Fortsätt rakt fram";
  if (type === "turn" || type === "end") return `Sväng ${direction}${road}`;
  return name ? `Fortsätt på ${name}` : "Fortsätt på vägen";
}

function routeProgress(position: LatLng, positions: LatLng[]) {
  let nearestIndex = 0;
  let nearestMeters = Number.POSITIVE_INFINITY;
  positions.forEach((routePosition, index) => {
    const meters = distanceKm(position, routePosition) * 1000;
    if (meters < nearestMeters) {
      nearestMeters = meters;
      nearestIndex = index;
    }
  });
  let remainingMeters = nearestMeters;
  for (let index = nearestIndex; index < positions.length - 1; index += 1) {
    remainingMeters += distanceKm(positions[index], positions[index + 1]) * 1000;
  }
  return { nearestMeters, remainingMeters };
}

const OSM_SOCKET_NAMES: Record<string, string> = {
  type2: "Type 2 (Socket)",
  type2_tethered: "Type 2 (Tethered)",
  type2_cable: "Type 2 (Socket)",
  type2_combo: "CCS (Type 2)",
  chademo: "CHAdeMO",
  tesla_supercharger: "Tesla Supercharger",
  tesla_destination: "Tesla Destination",
  schuko: "Schuko (Type F)",
  type1: "Type 1 (J1772)",
  type1_ccs: "CCS (Type 1)",
  type3: "Type 3",
  ccee: "CEE",
};

function parseOsmSocketTags(tags: Record<string, string>): EvConnection[] | undefined {
  const connections: EvConnection[] = [];
  for (const key in tags) {
    const match = key.match(/^socket:(.+?)(?::output|:voltage|:current|:ampere)?$/);
    if (!match) continue;
    const socketName = match[1];
    if (!OSM_SOCKET_NAMES[socketName]) continue;
    const value = tags[key];
    const qty = Number(value);
    if (!Number.isFinite(qty) || qty < 1) continue;
    const outputKey = `socket:${socketName}:output`;
    const voltageKey = `socket:${socketName}:voltage`;
    const currentKey = `socket:${socketName}:current`;
    const ampereKey = `socket:${socketName}:ampere`;
    const powerStr = tags[outputKey];
    const powerKW = powerStr ? parseFloat(powerStr.replace(/,/g, ".")) : undefined;
    const voltage = tags[voltageKey] ? parseFloat(tags[voltageKey].replace(/,/g, ".")) : undefined;
    const current = tags[currentKey] ? parseFloat(tags[currentKey].replace(/,/g, ".")) : tags[ampereKey] ? parseFloat(tags[ampereKey].replace(/,/g, ".")) : undefined;
    connections.push({
      quantity: qty,
      powerKW: powerKW ?? 0,
      type: OSM_SOCKET_NAMES[socketName],
      status: "Operativ",
      currentType: current && voltage ? "AC (Trefas)" : powerKW !== undefined && powerKW > 50 ? "DC" : "AC",
      amps: current ?? 0,
      voltage: voltage ?? 0,
    });
  }
  return connections.length > 0 ? connections : undefined;
}

// Källans text för laddningspriset ("20 SEK/hour", "6 SEK per hour") översätts
// till appens enda prisformat – kr per tim. kWh-priser är laddkostnad och får
// aldrig bli parkeringspris; sådana lämnas här utan värde (faller tillbaka på
// "Pris ej verifierat" / avgift enligt källan). Okända format kastas också,
// i stället för att visas i främmande format.
// Engelskska pris- och regelsnuttar svenskställs innan de når korten:
// "SEK 33 per 20 mins Mo-Sun" → "33 kr per 20 min mån–sön", "3-hour limit" → "max 3 tim".
const EN_DAY_SV: Record<string, string> = {
  man: "mån", mon: "mån", tis: "tis", tue: "tis", ons: "ons", wed: "ons", tor: "tor", thu: "tor",
  fre: "fre", fri: "fre", lor: "lör", sat: "lör", son: "sön", sun: "sön",
};
// "4.95" → "4,95": svenska belopp skrivs med decimal komma.
function svAmount(value: string): string {
  return value.replace(",", ".").replace(/\.(?=\d{1,2}\b)/, ",");
}

function enRuleToSv(text: string): string {
  if (!text) return text;
  let out = text;
  // Belopp i valutakoden SEK skrivs alltid som "kr" i svensk mod (engelska
  // läget vänder tillbaka till SEK via översättningen) – annars står
  // "SEK 4.95 kWh" och "SEK 33 per 20 mins Mo-Sun" i en svensk lista.
  out = out.replace(/\bSEK\s*(\d+(?:[.,]\d+)?)/g, (_m, amount) => `${svAmount(amount)} kr`);
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*SEK\b/g, (_m, amount) => `${svAmount(amount)} kr`);
  out = out.replace(/\bkr\s*(?:\/|per)?\s*kwh\b/gi, "kr/kWh");
  out = out.replace(/\b(\d+)\s*(?:mins|minutes|minuter)\b/gi, "$1 min");
  out = out.replace(/\bSEK\s*(\d+(?:[.,]\d+)?)\s*(?:\/|per)\s*(hour|hr|h)\b/gi, "$1 kr/tim");
  out = out.replace(/\b(\d+(?:[.,]\d+)?)\s*SEK\s*(?:\/|per)\s*(hour|hr|h)\b/gi, "$1 kr/tim");
  out = out.replace(/\bSEK\s*(\d+(?:[.,]\d+)?)\s*per\s*(\d+)\s*(?:min|mins|minutes)\b/gi, "$1 kr per $2 min");
  out = out.replace(/\b(\d+)\s*(?:sek)?\s*(?:\/|per)\s*(hour|hours|hr)\b/gi, "$1 kr/tim");
  out = out.replace(/\b(\d+)\s*-\s*hour\s*limit\b/gi, "max $1 tim");
  out = out.replace(/\blimit\b/gi, "begränsning");
  out = out.replace(/\b(Mo|Mon|Tue|Tu|Wed|We|Thu|Th|Fri|Fr|Sat|Sa|Sun|Su)(?:day)?\s*[-–]\s*(Mo|Mon|Tue|Tu|Wed|We|Thu|Th|Fri|Fr|Sat|Sa|Sun|Su)(?:day)?\b/g,
    (_m, first, second) => `${EN_DAY_SV[String(first).toLowerCase().slice(0, 3)] ?? first}–${EN_DAY_SV[String(second).toLowerCase().slice(0, 3)] ?? second}`);
  out = out.replace(/\bper (?:hour|day)\b/gi, (m) => (/hour/i.test(m) ? "/tim" : "/dygn"));
  return out;
}

// Ett belopp som står i en text om platsen ("95 kr/tim (OSM)", "Avgift enligt
// OpenStreetMap: 20 kr per hour") – inte ett taxecitat för gatan runtom.
function extractChargeAmount(text: string): string | null {
  // Tusentalsgrupperat belopp ("3 500 kr/månad") ska läsas som 3500 – annars
  // blir det trailing "500". Bara mellanslag, inte punkt, så att "1.500" inte ändras.
  const match = /((?:\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,4})(?:[.,]\d{1,2})?)\s*kr\s*\/\s*(tim|dygn|dag|m[nå]nad)/i.exec(text);
  if (!match) return null;
  const unit = /dygn|dag/i.test(match[2]) ? "dygn" : /m[nå]nad/i.test(match[2]) ? "månad" : "tim";
  const amount = match[1].replace(/[ \u00a0]/g, "").replace(",", ".");
  return `${amount} kr/${unit}`;
}

function normalizeParkingCharge(charge: string | undefined): string | undefined {
  const raw = enRuleToSv((charge ?? "").trim());
  if (!raw) return undefined;
  if (/kwh/i.test(raw)) return undefined;
  const swedish = (value: string) => value.replace(",", ".").replace(/(\d)\.(\d)/, "$1,$2");
  // Redan svenskt format behålls oförändrat.
  if (/^\d+(?:[.,]\d+)?\s*kr\s*\/\s*(?:tim|dygn|dag)$/i.test(raw)) return raw;
  // Hela uttrycket måste matcha – annars får vi aldrig urklipp som
  // "110 SEK/24 h" att bli "24 kr/tim". Enheten ska följa beloppet
  // direkt med "/" eller "per".
  const hourly = raw.match(/^~?\s*(\d+(?:[.,]\d+)?)\s*(?:sek)?\s*(?:\/\s*|\s+per\s+)\s*(?:hour|hours|h|timme|timmar)$/i);
  if (hourly) return `${swedish(hourly[1])} kr/tim`;
  const daily = raw.match(/^~?\s*(\d+(?:[.,]\d+)?)\s*(?:sek)?\s*(?:\/\s*|\s+per\s+)\s*(?:day|dygn|24\s*h)$/i);
  if (daily) return `${swedish(daily[1])} kr/dygn`;
  // "33 kr per 20 min" är en verklig avgiftsgradering – behåll på svensk form.
  const perMin = raw.match(/^~?\s*(\d+(?:[.,]\d+)?)\s*(?:sek)?\s*(?:\/\s*|\s+per\s+|\s*kr\s+per\s*)(\d+)\s*(?:min|mins|minutes|minuter)\b/i);
  if (perMin) return `${swedish(perMin[1])} kr/${perMin[2]} min`;
  return undefined;
}

function parseOsmParking(payload: unknown): ParkingPlace[] {
  if (!payload || typeof payload !== "object" || !("elements" in payload)) return [];
  const elements = (payload as { elements?: Array<Record<string, unknown>> }).elements;
  if (!Array.isArray(elements)) return [];

  return elements.flatMap((element): ParkingPlace[] => {
    const tags = (element.tags || {}) as Record<string, string>;
    if (NON_PUBLIC_OSM_ACCESS.has(tags.access)) return [];
    const center = element.center as { lat?: number; lon?: number } | undefined;
    const lat = Number(element.lat ?? center?.lat);
    const lng = Number(element.lon ?? center?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

    const isDisabledSpace = tags.amenity === "parking_space" && ["yes", "designated"].includes(tags.disabled);
    const isMotorcycleSpace = tags.amenity === "parking_space" && ["yes", "designated", "only"].includes(tags.motorcycle);
    const isChargingStation = tags.amenity === "charging_station";
    // Beskrivningen är ibland en prisuppgift ("SEK 33 per 20 mins Mo-Sun").
    // Då hör den hemma i priset med källan, inte som adress på kortet.
    const describedPrice = tags.description ? normalizeParkingCharge(enRuleToSv(tags.description)) : undefined;
    // "SEK 4.95 kWh" är en laddkostnad: normalizeParkingCharge kastar med
    // flit bort per-kWh-belopp, men texten är ändå en prissetning och får inte
    // stå kvar som adress på kortet.
    const descriptionIsPrice = !!tags.description && /\d\s*(?:kr|sek)\b|\b(?:kr|sek)\s*\d/i.test(enRuleToSv(tags.description));

    const free = tags.fee === "no";
    const streetAddress = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
    const taggedName = tags.name?.trim();
    const junkName = /^(typ\s*2(?:\s*uttag)?|type\s*2(?:\s*outlet)?|adress saknas|address missing)$/i.test(taggedName ?? "");
    const cleanTaggedName = junkName ? undefined : taggedName;
    // Ett garage är ett garage även om källan glömt tagga det – namn som
    // "P-hus …", "…garaget", "Parkaden", "NK Parkering" klassificeras om redan
    // vid intag, så Gata/Garage-filtren blir rena i båda riktningarna.
    const parkingTag = tags.parking || "surface";
    const garageByName = !isChargingStation && !isDisabledSpace && !isMotorcycleSpace
      && isGarageName([cleanTaggedName, tags.name, tags.operator, tags.brand].filter(Boolean).join(" "))
      && !/markparkering/i.test([cleanTaggedName, tags.name].filter(Boolean).join(" "));
    const kind = ["underground", "multi-storey", "garage", "sheds"].includes(parkingTag) || tags.building === "parking" || garageByName
      ? "garage"
      : parkingTag === "street_side" || parkingTag === "lane"
        ? "street"
        : "surface";
    // Operatörens riksnamn ("Parkering Stockholm") är ingen platsidentitet –
    // namnlösa anläggningar får sin adress i stället, annars dränks topplistan
    // av likadana generiska kort. Operatören visas i noteringen.
    const name = isDisabledSpace
      ? "Parkering för rörelsehindrade"
      : isMotorcycleSpace
        ? "MC-parkering"
        : isChargingStation
          ? (cleanTaggedName || (streetAddress ? `Laddplats ${streetAddress}` : "Laddstation"))
          : (cleanTaggedName || (streetAddress ? `Parkering ${streetAddress}` : (kind === "garage" ? "Parkeringsgarage" : "Parkering")));
    const paymentTags: string[] = [];
    if (tags["payment:easypark"] === "yes") paymentTags.push("easypark");
    if (tags["payment:parkster"] === "yes") paymentTags.push("parkster");
    if (tags["payment:epark"] === "yes") paymentTags.push("epark");
    if (tags["payment:mobill"] === "yes") paymentTags.push("mobill");
    const appTag = (tags["payment:app"] ?? "").toLowerCase();
    for (const candidate of ["easypark", "parkster", "epark", "mobill", "aimo", "apcoa"]) {
      if (appTag.includes(candidate) && !paymentTags.includes(candidate)) paymentTags.push(candidate);
    }
    const disabledSpacesVal = (() => {
      if (isDisabledSpace) return 1;
      const capDisabled = Number(tags["capacity:disabled"]);
      if (Number.isFinite(capDisabled)) return capDisabled;
      const disabledCap = Number(tags["disabled:capacity"]);
      if (Number.isFinite(disabledCap)) return disabledCap;
      if (tags.disabled === "yes" || tags.disabled === "designated") return 1;
      return undefined;
    })();
    const evSpacesVal = isChargingStation ? (Number.isFinite(Number(tags.capacity)) ? Number(tags.capacity) : 1) : Number.isFinite(Number(tags["capacity:charging"])) ? Number(tags["capacity:charging"]) : undefined;
    const evConnectionsVal = isChargingStation ? parseOsmSocketTags(tags) : undefined;
    const mcSpacesVal = isMotorcycleSpace
      ? 1
      : Number.isFinite(Number(tags["capacity:motorcycle"]))
        ? Number(tags["capacity:motorcycle"])
        : ["yes", "designated", "only"].includes(tags.motorcycle)
          ? Number(tags.capacity) || 1
          : undefined;

    return [{
      id: `osm-${String(element.type)}-${String(element.id)}`,
      name,
      address: streetAddress
        || (descriptionIsPrice || !tags.description ? "Adress saknas" : enRuleToSv(tags.description)),
      area: tags["addr:suburb"] || tags["addr:city"] || "Stockholm",
      lat,
      lng,
      kind: isChargingStation ? "charger" : kind,
      tariff: null,
      free,
      maxMinutes: parseOsmMaxstay(tags.maxstay),
      priceText: free
        ? "Avgiftsfri enligt OpenStreetMap"
        // Ett siffrpris från OSM citaras alltid med källan – en uniform
        // "95 kr/tim" ska gå att spåra till OpenStreetMap, inte se ut som appens löfte.
        : (() => {
            const normalized = normalizeParkingCharge(tags.charge) || describedPrice;
            if (normalized) return `${normalized} enligt OpenStreetMap`;
            // Utan belopp är "det finns avgift" ingen prisuppgift – kortet får
            // ärliga "Pris ej verifierat" och källpåståendet i noteringen.
            return "Pris ej verifierat";
          })(),
      note: [
        tags.operator ? `Enligt OpenStreetMap: ${enRuleToSv(tags.operator)}.` : null,
        tags.fee === "yes" && !normalizeParkingCharge(tags.charge) && !describedPrice
          ? "OpenStreetMap anger att avgift finns men uppger inget belopp."
          : null,
        describedPrice ? `Avgift enligt OpenStreetMap: ${enRuleToSv(tags.description)}.` : null,
        !describedPrice && descriptionIsPrice ? `OpenStreetMap anger ${enRuleToSv(tags.description)} – parkeringsavgiften framgår inte.` : null,
        isDisabledSpace
          ? "Handikapparkering. Gällande regler skyltas på plats."
          : isMotorcycleSpace
          ? "MC-parkering enligt OpenStreetMap. Kontrollera skyltning och fordonsslag på plats."
          : isChargingStation
          ? "Laddstation enligt OpenStreetMap. Ladd- och parkeringsavgift verifieras inte av denna källa."
          : free
            ? tags.fee === "no"
              ? "Markerad som avgiftsfri i OpenStreetMap. Kontrollera skyltningen på plats."
              : "Markerad som avgiftsfri i OpenStreetMap. Kontrollera alltid skyltning på plats."
            : "Pris saknas eller är osäkert i OpenStreetMap. Kontrollera infart eller skyltning på plats.",
        // Råpriset från källan sparas när vi inte visar det oförändrat, så att
        // inget försvinner (t.ex. kWh-kostnad som inte är parkeringspris).
        tags.charge && normalizeParkingCharge(tags.charge) !== tags.charge.trim()
          ? `Källans prisuppgift: ${tags.charge.trim()}.`
          : null,
      ].filter(Boolean).join(" "),
      spaces: Number.isFinite(Number(tags.capacity)) ? Number(tags.capacity) : undefined,
      disabledSpaces: disabledSpacesVal,
      mcSpaces: mcSpacesVal,
      evSpaces: evSpacesVal,
      evConnections: evConnectionsVal,
      operator: tags.operator || tags.brand || undefined,
      paymentTags: paymentTags.length > 0 ? paymentTags : undefined,
      source: "osm",
    }];
  });
}

type ApiFacility = {
  Name?: string;
  Namn?: string;
  Adress?: string;
  AdressLatitud?: number;
  AdressLongitud?: number;
  Anlaggningstyp?: string;
  AntalBesokPlatser?: number;
  AntalBesokPlatserRorelsehindrad?: number;
  AntalBesokPlatserMc?: number;
  AntalLaddplatserBesokBil?: number;
  AntalLaddplatserBesokMc?: number;
  GeografisktOmrade?: string;
  Omrade?: string;
  Besokstaxa?: { Galler?: string; Taxa?: number; Tidsenhet?: string };
  BesokstaxaCollection?: Array<{ Galler?: string; Taxa?: number; Tidsenhet?: string; ParkeringsTypNamn?: string }>;
};

type StockholmParkingFacility = {
  id?: string;
  name?: string;
  url?: string;
  location?: { address?: string; areaCode?: string; position?: { latitude?: number; longitude?: number } };
  visitorTaxes?: Array<{ tax?: number; timeUnit?: string; active?: string; parkingTypeName?: string }>;
  facilityType?: string;
  features?: {
    totalVisitorSpace?: number;
    totalDisabledSpaces?: number;
    totalMcVisitorSpaces?: number;
    loadingSpacesCarVisitors?: number;
    fastLoadingSpaces?: number;
  };
  isVisit?: boolean;
  isGarage?: boolean;
  isSurfaceParking?: boolean;
  facilityNumber?: string;
};

// Stadens data anger långa enhetsnamn; kortet ska visa den svenska kortformen.
const RATE_UNITS: Array<[RegExp, string]> = [
  [/^tim/i, "tim"], [/^min/i, "min"], [/^kv/i, "kväll"], [/^natt/i, "natt"],
  [/^dygn/i, "dygn"], [/^24/i, "dygn"], [/^manad/i, "månad"], [/^vecka/i, "vecka"],
];
function shortUnitOf(unit?: string) {
  const value = (unit ?? "").trim();
  if (!value) return "tim";
  const hit = RATE_UNITS.find(([pattern]) => pattern.test(value));
  return hit ? hit[1] : value.toLowerCase();
}

function parseApiParking(payload: unknown): ParkingPlace[] {
  const currentFacilities = (payload as { Hits?: StockholmParkingFacility[] } | null)?.Hits;
  if (Array.isArray(currentFacilities)) {
    return currentFacilities.flatMap((facility): ParkingPlace[] => {
      const lat = Number(facility.location?.position?.latitude);
      const lng = Number(facility.location?.position?.longitude);
      if (!facility.name || facility.isVisit === false || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
      // Besökstaxan för parkering väljs – inte en laddtaxa (kr/kWh) och inte
      // automatiskt den första posten i listan. Stadens data har blandade
      // enhetsnamn ("Timme", "24 Timmar", "Kväll"), och kortet ska visa den
      // svenska kortformen.
      const taxes = (facility.visitorTaxes ?? []).filter((entry) => Number.isFinite(Number(entry.tax)));
      const rateRank = (entry: { timeUnit?: string }) => {
        const unit = normalize(entry.timeUnit ?? "");
        if (/^tim/.test(unit)) return 0;
        if (/^min/.test(unit)) return 1;
        if (/^kv/.test(unit)) return 2;
        if (/^natt/.test(unit)) return 3;
        if (/^24|^dygn/.test(unit)) return 4;
        if (/^manad/.test(unit)) return 7;
        return 5;
      };
      const parkingTaxes = taxes.filter((entry) => !/kwh/i.test(entry.timeUnit ?? ""));
      const tax = [...parkingTaxes].sort((first, second) => rateRank(first) - rateRank(second))[0];
      const free = Number(tax?.tax) === 0;
      const priceText = free
        ? "Avgiftsfri enligt Stockholm Parkering"
        : tax
          ? `${tax.tax} kr/${shortUnitOf(tax.timeUnit)}`
          : "Pris ej rapporterat";
      // Stadens data skriver "1900-0100"; klockslagstilen ska vara läsbar.
      const rateList = parkingTaxes.map((entry) => {
        const active = (entry.active ?? "").replace(/(\d{2})(\d{2})\s*-\s*(\d{2})(\d{2})/g, "$1:$2–$3:$4");
        return `${entry.parkingTypeName ?? "Besöksparkering"} ${entry.tax} kr/${shortUnitOf(entry.timeUnit)}${active ? ` – ${active}` : ""}`;
      });
      const evSpaces = (facility.features?.loadingSpacesCarVisitors ?? 0) + (facility.features?.fastLoadingSpaces ?? 0);
      return [{
        // Anläggningsnumret är det stadens skyltar och laddnätet använder
        // ("Viking P-Hus 101710"). Det får inte bli en egen plats för anläggningen
        // som redan finns med rätt namn – numret städas bort och blir sökord i stället.
        id: `api-${facility.facilityNumber ?? facility.id ?? facility.name.replace(/\s+/g, "-")}`,
        // Livet levererar namn med anläggningsnummer ("Viking P-Hus 101710") –
        // samma städning som för laddnätet, så en anläggning ger ett kort.
        name: cleanChargerName(facility.name) || facility.name,
        address: facility.location?.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        area: facility.location?.areaCode || "Stockholm",
        lat,
        lng,
        kind: facility.isGarage || normalize(facility.facilityType ?? "").includes("garage") ? "garage" : "surface",
        tariff: null,
        free,
        priceText,
        note: tax
          ? `Pris enligt Stockholm Parkering (Stockholms stad) för anläggning ${facility.facilityNumber ?? facility.id ?? facility.name}: ${rateList.join("; ")}.`
          : "Pris saknas i Stockholm Parkerings aktuella data. Kontrollera skyltningen på plats.",
        spaces: facility.features?.totalVisitorSpace || undefined,
        disabledSpaces: facility.features?.totalDisabledSpaces || undefined,
        mcSpaces: facility.features?.totalMcVisitorSpaces || undefined,
        evSpaces: evSpaces || undefined,
        rateList: rateList.length > 0 ? rateList : undefined,
        rateSource: tax ? "Stockholm Parkering" : undefined,
        operator: "Stockholm Parkering",
        facilityNumber: facility.facilityNumber || undefined,
        facilityUrl: facility.url ? `https://www.stockholmparkering.se${facility.url}` : undefined,
        // Numret åker bort ur titeln men inte ur sökningen: den som slår upp
        // skyltens "101710" ska träffa anläggningen, inte få noll träffar.
        searchTerms: facility.facilityNumber ? String(facility.facilityNumber) : undefined,
        source: "api",
      }];
    });
  }
  if (!Array.isArray(payload)) return [];
  return (payload as ApiFacility[]).flatMap((f): ParkingPlace[] => {
    const name = f.Namn ?? f.Name;
    if (!f.AdressLatitud || !f.AdressLongitud || !name) return [];
    const lat = Number(f.AdressLatitud);
    const lng = Number(f.AdressLongitud);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

    const totalSpots = f.AntalBesokPlatser ?? 0;
    const kind = normalize(f.Anlaggningstyp ?? "").includes("garage") ? "garage" : "surface";
    const tax = f.BesokstaxaCollection?.find((entry) => entry.Taxa != null) ?? f.Besokstaxa;
    const free = tax?.Taxa === 0;
    const priceText = free ? "Avgiftsfri enligt Stockholm Parkering" : tax ? `${tax.Taxa} kr/${tax.Tidsenhet?.toLowerCase() ?? "timme"}` : "Pris ej rapporterat";

    return [{
      id: `api-${name.replace(/\s+/g, "-")}`,
      name,
      address: f.Adress || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      area: f.GeografisktOmrade || f.Omrade || "Stockholm",
      lat,
      lng,
      kind,
      tariff: null,
      free,
      priceText,
      note: tax
          ? `Taxa: ${tax.Galler ?? "Se skyltning"}. ${tax.Taxa} kr/${tax.Tidsenhet?.toLowerCase() ?? "tim"}.`
          : "Pris saknas i Stockholm Parkerings API. Kontrollera skyltningen på plats.",
      spaces: totalSpots > 0 ? totalSpots : undefined,
      disabledSpaces: (f.AntalBesokPlatserRorelsehindrad ?? 0) > 0 ? f.AntalBesokPlatserRorelsehindrad : undefined,
      mcSpaces: (f.AntalBesokPlatserMc ?? 0) > 0 ? f.AntalBesokPlatserMc : undefined,
      evSpaces: (f.AntalLaddplatserBesokBil ?? 0) > 0 ? f.AntalLaddplatserBesokBil : undefined,
      source: "api",
    }];
  });
}

type OcmPoi = {
  ID: number;
  AddressInfo: {
    Title?: string;
    AddressLine1?: string;
    Town?: string;
    Latitude: number;
    Longitude: number;
    AccessComments?: string;
  };
  NumberOfPoints?: number;
  UsageCost?: string;
  Connections?: Array<{
    ConnectionTypeID?: number;
    StatusTypeID?: number;
    LevelID?: number;
    PowerKW?: number;
    Quantity?: number;
    CurrentTypeID?: number;
    Amps?: number;
    Voltage?: number;
  }>;
};

const CONN_TYPE_NAMES: Record<number, string> = {
  0: "Okänd",
  1: "Type 1 (J1772)",
  2: "Type 2 (Socket)",
  25: "Type 2 (Tethered)",
  27: "Type 3A",
  28: "Type 3",
  30: "Tesla Connector",
  33: "CCS (Type 2)",
  1036: "CHAdeMO",
};

const CURRENT_TYPE_NAMES: Record<number, string> = {
  10: "AC (Enfas)",
  20: "AC (Trefas)",
  30: "DC",
};

const STATUS_NAMES: Record<number, string> = {
  50: "Operativ",
  75: "Delvis operativ",
  100: "Stängd",
};

function parseOcmParking(payload: unknown): ParkingPlace[] {
  if (!Array.isArray(payload)) return [];
  return (payload as OcmPoi[]).flatMap((p): ParkingPlace[] => {
    const addr = p.AddressInfo;
    if (!addr || !Number.isFinite(addr.Latitude) || !Number.isFinite(addr.Longitude)) return [];
    const totalPoints = p.NumberOfPoints ?? 1;
    const rawConnections: EvConnection[] = (p.Connections ?? []).flatMap((c): EvConnection[] => {
      const qty = c.Quantity ?? 1;
      const kw = c.PowerKW ?? 0;
      if (qty < 1 || kw < 1) return [];
      return [{
        quantity: qty,
        powerKW: kw,
        type: CONN_TYPE_NAMES[c.ConnectionTypeID ?? 0] ?? "Okänd",
        status: STATUS_NAMES[c.StatusTypeID ?? 0] ?? "Okänd",
        currentType: CURRENT_TYPE_NAMES[c.CurrentTypeID ?? 0] ?? "",
        amps: c.Amps ?? 0,
        voltage: c.Voltage ?? 0,
      }];
    });
    // Samma kontakttyp upprepad i källan slås samman till en rad med summerad
    // mängd – inga dubbla "Okänd"-rader i detaljen.
    const connectionSummary = new Map<string, EvConnection>();
    for (const connection of rawConnections) {
      const key = `${connection.type}|${connection.powerKW}|${connection.status}`;
      const previous = connectionSummary.get(key);
      if (previous) {
        previous.quantity += connection.quantity;
        previous.amps = Math.max(previous.amps, connection.amps);
        previous.voltage = Math.max(previous.voltage, connection.voltage);
      } else {
        connectionSummary.set(key, { ...connection });
      }
    }
    const connections = [...connectionSummary.values()];
    return [{
      id: "ocm-" + p.ID,
      name: cleanChargerName(addr.Title) || "Laddstation",
      address: cleanChargerAddress(addr.AddressLine1) || cleanChargerName(addr.Title) || "",
      area: addr.Town || "Stockholm",
      lat: addr.Latitude,
      lng: addr.Longitude,
      kind: "charger",
      tariff: null,
      free: false,
      // UsageCost beskriver laddkostnaden (ofta kr/kWh) – det är inte ett
      // parkeringspris och får inte stå i prisrutan. Källan sparas i noteringen.
      priceText: "Pris ej verifierat",
      note: [
        addr.AccessComments ? "Info: " + cleanChargerName(addr.AccessComments) : null,
        "Laddplats från Open Charge Map. Ingen parkeringsavgift publiceras i källan – ladd- och parkeringsavgift anges vid stolpen.",
        p.UsageCost ? `Laddkostnad enligt källan: ${p.UsageCost}.` : null,
      ].filter(Boolean).join(" "),
      evSpaces: totalPoints,
      evConnections: connections.length > 0 ? connections : undefined,
      source: "ocm",
    }];
  });
}

type OfficialFeature = {
  id?: string | number;
  type?: string;
  geometry?: { type?: string; coordinates?: unknown };
  properties?: Record<string, unknown>;
  [key: string]: unknown;
};

type OfficialRule = "pmotorcykel" | "prorelsehindrad" | "ptillaten";

function officialCoordinate(value: unknown): LatLng | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lng = Number(value[0]);
  const lat = Number(value[1]);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

function officialLinePositions(value: unknown): LatLng[] {
  if (!Array.isArray(value)) return [];
  const directLine = value.map(officialCoordinate);
  if (directLine.length >= 2 && directLine.every((position): position is LatLng => position !== null)) return directLine;

  return value
    .map(officialLinePositions)
    .sort((first, second) => second.length - first.length)[0] ?? [];
}

function lineMidpoint(positions: LatLng[]): LatLng | null {
  if (positions.length === 0) return null;
  if (positions.length === 1) return positions[0];

  const segmentLengths = positions.slice(1).map((position, index) => distanceKm(positions[index], position));
  const totalLength = segmentLengths.reduce((sum, length) => sum + length, 0);
  if (totalLength === 0) return positions[0];

  let traversed = 0;
  for (let index = 0; index < segmentLengths.length; index += 1) {
    const segmentLength = segmentLengths[index];
    if (traversed + segmentLength >= totalLength / 2) {
      const progress = (totalLength / 2 - traversed) / segmentLength;
      const start = positions[index];
      const end = positions[index + 1];
      return [start[0] + (end[0] - start[0]) * progress, start[1] + (end[1] - start[1]) * progress];
    }
    traversed += segmentLength;
  }
  return positions[positions.length - 1];
}

function isWithinArea(place: ParkingPlace, scope: AreaScope) {
  const positions = place.positions?.length ? place.positions : [[place.lat, place.lng] as LatLng];
  return positions.some((position) => distanceKm(scope.center, position) <= scope.radiusKm) || distanceKm(scope.center, [place.lat, place.lng]) <= scope.radiusKm;
}

function pointInPolygon(point: LatLng, polygon: LatLng[]) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [latCurrent, lngCurrent] = polygon[index];
    const [latPrevious, lngPrevious] = polygon[previous];
    const crossesRay = (lngCurrent > point[1]) !== (lngPrevious > point[1])
      && point[0] < ((latPrevious - latCurrent) * (point[1] - lngCurrent)) / (lngPrevious - lngCurrent) + latCurrent;
    if (crossesRay) inside = !inside;
  }
  return inside;
}

// Shoelace i lokala meter – används endast för att välja det mest specifika taxeområdet vid överlapp.
function polygonAreaM2(polygon: LatLng[]) {
  const metersPerDegree = 111_320;
  const lngScale = Math.cos((STOCKHOLM_CENTER[0] * Math.PI) / 180) * metersPerDegree;
  let total = 0;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const xPrevious = polygon[previous][1] * lngScale;
    const yPrevious = polygon[previous][0] * metersPerDegree;
    const xCurrent = polygon[index][1] * lngScale;
    const yCurrent = polygon[index][0] * metersPerDegree;
    total += xPrevious * yCurrent - xCurrent * yPrevious;
  }
  return Math.abs(total / 2);
}

function segmentDistanceKm(point: LatLng, start: LatLng, end: LatLng) {
  const steps = Math.max(2, Math.min(80, Math.ceil(distanceKm(start, end) / 0.02)));
  let nearest = Number.POSITIVE_INFINITY;
  for (let step = 0; step <= steps; step += 1) {
    const progress = step / steps;
    const sample: LatLng = [
      start[0] + (end[0] - start[0]) * progress,
      start[1] + (end[1] - start[1]) * progress,
    ];
    nearest = Math.min(nearest, distanceKm(point, sample));
  }
  return nearest;
}

// Taxan för en valfri punkt: gatumarkeringar (0–60 m) väger tyngre än områdespolygonerna,
// och vid överlappande områden väljs den minsta (mest specifika) polygonen.
function tariffAtPosition(point: LatLng): { tariff: TariffId; street?: string } | null {
  const streetMatch = TAX_STREETS.reduce<{ tariff: TariffId; name: string; distance: number } | null>((closest, segment) => {
    let nearest = Number.POSITIVE_INFINITY;
    for (let index = 0; index < segment.positions.length - 1; index += 1) {
      nearest = Math.min(nearest, segmentDistanceKm(point, segment.positions[index], segment.positions[index + 1]));
    }
    if (nearest > 0.06) return closest;
    if (closest && closest.distance <= nearest) return closest;
    return { tariff: segment.tariff, name: segment.name, distance: nearest };
  }, null);
  if (streetMatch) return { tariff: streetMatch.tariff, street: streetMatch.name };

  const areaMatch = TAX_AREAS
    .filter((area) => pointInPolygon(point, area.positions))
    .map((area) => ({ tariff: area.tariff, area: polygonAreaM2(area.positions) }))
    .sort((first, second) => first.area - second.area)[0];
  return areaMatch ? { tariff: areaMatch.tariff } : null;
}

function officialProperty(properties: Record<string, unknown>, ...names: string[]): string | undefined {
  const matchingName = Object.keys(properties).find((key) =>
    names.some((name) => key.toLowerCase() === name.toLowerCase()),
  );
  const value = matchingName ? properties[matchingName] : undefined;
  return typeof value === "string" || typeof value === "number" ? String(value).trim() || undefined : undefined;
}

function formatOfficialTime(value: string | undefined): string | undefined {
  if (!value || !/^\d{1,4}$/.test(value)) return undefined;
  const paddedValue = value.padStart(4, "0");
  const hours = Number(paddedValue.slice(0, 2));
  const minutes = Number(paddedValue.slice(2));
  if (hours > 23 || minutes > 59) return undefined;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

// Maxtid från Trafikkontorets föreskrifter (max_minutes prioriteras, annars max_hours).
function officialMaxMinutes(properties: Record<string, unknown>): number | undefined {
  const minutes = Number(String(officialProperty(properties, "max_minutes") ?? "").replace(",", "."));
  if (Number.isFinite(minutes) && minutes > 0 && minutes <= 24 * 60) return Math.round(minutes);
  const hours = Number(String(officialProperty(properties, "max_hours") ?? "").replace(",", "."));
  if (Number.isFinite(hours) && hours > 0 && hours <= 24) return Math.round(hours * 60);
  return undefined;
}

// OSM maxstay skrivs som "2 hours", "90 minutes" eller "30 min".
// Bart "m" tolkas inte (kan betyda månad) – minuter kräver minst "min".
function parseOsmMaxstay(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = value.match(/([\d.,]+)\s*(minuter|minut|mins|minute|minutes|min|timmar|timme|hours|hour|hrs|hr|tim|h)/i);
  if (!match) return undefined;
  const amount = Number(match[1].replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  const unit = match[2].toLowerCase();
  const isMinute = /^(min|mins|minute|minutes|minut|minuter)$/.test(unit);
  const minutes = isMinute ? amount : amount * 60;
  return minutes > 0 && minutes <= 24 * 60 ? Math.round(minutes) : undefined;
}

function officialRuleDetails(properties: Record<string, unknown>): string[] {
  const maxMinutes = officialProperty(properties, "max_minutes");
  const maxHours = officialProperty(properties, "max_hours");
  const startTime = formatOfficialTime(officialProperty(properties, "start_time"));
  const endTime = formatOfficialTime(officialProperty(properties, "end_time"));
  const dayType = officialProperty(properties, "day_type");
  const startWeekday = officialProperty(properties, "start_weekday");
  const details: string[] = [];

  if (maxMinutes) details.push(`Max ${maxMinutes} min`);
  else if (maxHours) details.push(`Max ${maxHours} tim`);

  const days = [dayType, startWeekday].filter(Boolean).join(", ");
  if (startTime && endTime) details.push(`${days ? `${days} ` : ""}${startTime}–${endTime}`);
  else if (days) details.push(days);

  return details;
}

function parseOfficialRuleParking(payload: unknown, rule: OfficialRule): ParkingPlace[] {
  const container = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const features = Array.isArray(payload)
    ? payload
    : Array.isArray(container.features)
      ? container.features
      : Object.values(container).find(Array.isArray) ?? [];
  if (!Array.isArray(features)) return [];

  return (features as OfficialFeature[]).flatMap((feature, index): ParkingPlace[] => {
    const properties = feature.properties ?? feature as Record<string, unknown>;
    const geometry = feature.geometry ?? properties.geometry as OfficialFeature["geometry"];
    const positions = officialLinePositions(geometry?.coordinates ?? properties.coordinates ?? properties.koordinater);
    const point = lineMidpoint(positions);
    if (!point) return [];
    const [lat, lng] = point;
    const rawStreetName = officialProperty(properties, "street_name", "gata", "street", "gatunamn");
    const streetName = canonicalStreetName(rawStreetName);
    const addressValue = officialProperty(properties, "address", "adress");
    const address = addressValue && !/^<.*saknas>$/i.test(addressValue) ? canonicalStreetName(addressValue) : streetName;
    const citation = officialProperty(properties, "citation", "föreskrift", "foreskrift");
    const serviceText = officialProperty(properties, "other_info", "beskrivning", "description");
    const tariff = officialProperty(properties, "parking_rate", "avgift", "taxa");
    const placeType = officialProperty(properties, "vf_plats_typ");
    const vehicle = officialProperty(properties, "vehicle", "fordon");
    const district = officialProperty(properties, "city_district", "stadsdel");
    const normalizedPlaceType = normalize(placeType ?? "");
    const normalizedVehicle = normalize(vehicle ?? "");
    const isMotorcycle = rule === "pmotorcykel" || normalizedPlaceType.includes("motorcykel") || normalizedVehicle.includes("motorcykel");
    const isDisabled = rule === "prorelsehindrad" || normalizedPlaceType.includes("rorelsehindrad") || normalizedVehicle.includes("rorelsehindrad");
    // Platser som är reserverade för särskilda fordon (beskickningsbilar, cyklar m.m.)
    // får inte användas av allmänheten och ska därför inte visas som ledig parkering.
    const isReservedForOthers = !isMotorcycle && !isDisabled
      && (normalizedPlaceType.includes("reserverad") || normalizedPlaceType.includes("beskickning"));
    if (isReservedForOthers) return [];
    const isFree = /^avgiftsfri\b/i.test(tariff ?? "");
    const tariffMatch = normalize(tariff ?? "").match(/\btaxa\s*([1-5])\b/);
    const tariffId = tariffMatch ? Number(tariffMatch[1]) as TariffId : null;
    const restrictionDetails = officialRuleDetails(properties);
    const maxMinutes = officialMaxMinutes(properties);
    const otherInfo = restrictionDetails.join(" · ") || undefined;
    const identifier = String(feature.id ?? officialProperty(properties, "id", "objectid", "feature_object_id", "fid") ?? `${lat}-${lng}-${index}`);
    // En del poster har en kod (t.ex. "7") i stället för en platsbeteckning – visa då gatunamnet.
    const readableName = placeType && placeType.length >= 4 && !/^[\d\s-]+$/.test(placeType) ? placeType : streetName;
    return [{
      id: `stockholm-open-data-${rule}-${identifier}`,
      name: isMotorcycle ? "MC-parkering" : isDisabled ? "Parkering för rörelsehindrade" : readableName || "Gatuparkering",
      typeLabel: readableName && readableName !== streetName ? readableName : undefined,
      // Stadens register har två stavningar för samma backe – den andra
      // stavningen får stå kvar som sökord så att den som skriver fel ändå
      // hittar platsen (kortet visar den kanoniska stavningen).
      searchTerms: rawStreetName && rawStreetName !== streetName ? String(rawStreetName) : undefined,
      address: address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      area: district ? `Stockholms stad · ${district}` : "Stockholms stad",
      lat,
      lng,
      positions,
      kind: "street",
      tariff: tariffId,
      free: isFree,
      priceText: tariff == null ? "Taxa ej rapporterad i föreskriften" : `Taxa enligt Stockholms stad: ${String(tariff)}`,
      note: [citation && `Föreskrift: ${citation}`, otherInfo].filter(Boolean).join(" · ") || (isMotorcycle
        ? "Endast motorcyklar enligt Stockholms stads gällande föreskrift. Kontrollera skyltning på plats."
        : isDisabled
          ? "För rörelsehindrade med tillstånd enligt Stockholms stads gällande föreskrift. Kontrollera skyltning på plats."
          : "Tillåten gatuparkering enligt Stockholms stads gällande föreskrift. Kontrollera alltid skyltning på plats."),
      serviceText,
      maxMinutes,
      disabledSpaces: isDisabled ? 1 : undefined,
      mcSpaces: isMotorcycle ? 1 : undefined,
      source: "stockholm-open-data",
    }];
  });
}

// Coalesces identical in-flight Overpass queries. Map movements and filter changes can
// request the same area before the first response arrives; share that request rather
// than consuming another public Overpass slot. Failed requests are removed immediately.
const overpassInFlight = new Map<string, Promise<unknown>>();

function fetchOverpass(query: string): Promise<unknown> {
  const existing = overpassInFlight.get(query);
  if (existing) return existing;
  const request = fetchOverpassUnshared(query).finally(() => {
    if (overpassInFlight.get(query) === request) overpassInFlight.delete(query);
  });
  overpassInFlight.set(query, request);
  return request;
}

async function fetchOverpassUnshared(query: string) {
  let lastError: Error | undefined;
  const body = `data=${encodeURIComponent(query)}`;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body,
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Overpass svarade ${response.status}`);
      const text = await response.text();
      if (!text.trim().startsWith("{")) throw new Error(`Overpass svarade ej JSON (${endpoint})`);
      return JSON.parse(text);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Overpass kunde inte nås");
    } finally {
      window.clearTimeout(timeout);
    }
  }
  throw lastError ?? new Error("Overpass kunde inte nås");
}

function bundledDataUrls(fileName: string) {
  return Array.from(new Set([
    `${import.meta.env.BASE_URL}data/${fileName}`,
    `/data/${fileName}`,
  ]));
}

const jsonDataInFlight = new Map<string, Promise<unknown>>();

function fetchJsonWithBundledFallback(apiUrl: string, fileName: string, init?: RequestInit): Promise<unknown> {
  const key = `${init?.method ?? "GET"}:${apiUrl}:${typeof init?.body === "string" ? init.body : ""}`;
  const existing = jsonDataInFlight.get(key);
  if (existing) return existing;
  const request = fetchJsonWithBundledFallbackUnshared(apiUrl, fileName, init).finally(() => {
    if (jsonDataInFlight.get(key) === request) jsonDataInFlight.delete(key);
  });
  jsonDataInFlight.set(key, request);
  return request;
}

async function fetchJsonWithBundledFallbackUnshared(apiUrl: string, fileName: string, init?: RequestInit) {
  // Den inbyggda appen (Capacitor) har ingen lokal /api-proxy, så hoppa direkt till paketerad data.
  if (!isNativeApp()) {
    try {
      const response = await fetch(apiUrl, init);
      if (response.ok && (response.headers.get("content-type") ?? "").includes("json")) return response.json();
    } catch {
      // GitHub Pages has no API proxy, so use the bundled public-data snapshot.
    }
  }

  for (const bundledUrl of bundledDataUrls(fileName)) {
    try {
      const bundledResponse = await fetch(bundledUrl);
      if (bundledResponse.ok) {
        return await bundledResponse.json();
      }
    } catch {
      // Nätfel eller ogiltig JSON på den här adressen – prova nästa.
    }
  }

  throw new Error(`Kunde inte hämta ${fileName}`);
}

type NobilStation = {
  csmd?: NobilStation;
  id?: string | number;
  active?: boolean | number | string;
  name?: string;
  address?: string;
  city?: string;
  geolocation?: string;
  chargerpointnumber?: number | string;
  usercomment?: string;
  accessibility?: string;
  parkingfee?: boolean | number | string;
  Street?: string;
  House_number?: string;
  City?: string;
  Position?: string;
  Number_charging_points?: number | string;
  Description_of_location?: string;
  User_comment?: string;
  Station_status?: number | string;
  International_id?: string;
};

function parseNobilParking(payload: unknown): ParkingPlace[] {
  const items = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? Object.values(payload as Record<string, unknown>).find(Array.isArray) ?? []
      : [];
  if (!Array.isArray(items)) return [];

  return (items as NobilStation[]).flatMap((station): ParkingPlace[] => {
    const details = station.csmd ?? station;
    if (details.active === false || details.active === 0 || details.active === "false" || details.Station_status === 0 || details.Station_status === "0") return [];
    const coordinates = (details.geolocation ?? details.Position)?.match(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/);
    if (!coordinates) return [];
    const lat = Number(coordinates[1]);
    const lng = Number(coordinates[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

    return [{
      id: `nobil-${String(details.International_id ?? details.id ?? `${lat}-${lng}`)}`,
      name: cleanChargerName(details.name) || "Laddstation",
      address: cleanChargerAddress(details.address) || cleanChargerAddress([details.Street, details.House_number].filter(Boolean).join(" ")) || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      area: details.city || details.City || "Stockholm",
      lat,
      lng,
      kind: "charger",
      tariff: null,
      free: false,
      priceText: "Pris ej verifierat",
      note: [details.accessibility, details.usercomment, details.Description_of_location, details.User_comment].filter(Boolean).join(". ") || "Laddplats från NOBIL (laddinfrastrukturens nationella databas). Ingen parkeringsavgift publiceras i källan – ladd- och parkeringsavgift anges vid stolpen.",
      evSpaces: Number(details.chargerpointnumber ?? details.Number_charging_points) > 0 ? Number(details.chargerpointnumber ?? details.Number_charging_points) : 1,
      source: "nobil",
    }];
  });
}

function categoryLabel(category: Category) {
  if (typeof category === "number") return `Taxa ${category}`;
  if (category === "garage") return "Garage";
  if (category === "street") return "Gatuparkering";
  if (category === "free") return "Gratis";
  if (category === "disabled") return "Handikapp";
  if (category === "ev") return "Elbil";
  if (category === "mc") return "MC";
  if (category === "resident") return "Boende";
  return "Alla parkeringar";
}

function replaceSource(places: ParkingPlace[], source: ParkingPlace["source"], incoming: ParkingPlace[]) {
  return [...places.filter((place) => place.source !== source), ...incoming];
}

function mergePlacesById(places: ParkingPlace[], incoming: ParkingPlace[]) {
  const merged = new Map(places.map((place) => [place.id, place]));
  incoming.forEach((place) => merged.set(place.id, place));
  return [...merged.values()];
}

function replaceOfficialRules(places: ParkingPlace[], rules: OfficialRule[], incoming: ParkingPlace[]) {
  const prefixes = rules.map((rule) => `stockholm-open-data-${rule}-`);
  return [...places.filter((place) => !prefixes.some((prefix) => place.id.startsWith(prefix))), ...incoming];
}

function parkingRecordScore(place: ParkingPlace) {
  const sourceScore = place.source === "api" ? 5 : place.source === "local" ? 4 : place.source === "ocm" ? 3 : place.source === "nobil" ? 2 : 1;
  const priceScore = /ej verifierat|ej rapporterat|saknas/i.test(place.priceText) ? 0 : 3;
  const addressScore = /^[-\d.]+,\s*[-\d.]+$/.test(place.address) || normalize(place.address) === normalize(place.name) ? 0 : 2;
  return sourceScore + priceScore + addressScore + (place.spaces ? 1 : 0);
}

// Vad källan faktiskt påstår om priset: gratis, taxe-id eller ett timpris i
// kronor. null = inget påstående (då finns det inget att jämföra eller gissa).
// Timpris används medvetet – laddkostnad i kr/kWh är en annan sak och får inte
// jämföras med parkeringspris.
function claimedPriceState(place: ParkingPlace): string | null {
  if (place.free) return "free";
  if (isTariffId(place.tariff)) return `tariff:${place.tariff}`;
  const hourly = /(\d+(?:[.,]\d+)?)\s*kr\s*\/\s*tim/i.exec(place.priceText ?? "");
  if (hourly) return `kr:${hourly[1].replace(",", ".")}`;
  // Källan påstår att avgift finns utan att ange belopp – det motsäger varken
  // en taxa eller ett timpris, men det motsäger "avgiftsfri".
  if (/^avgift enligt/i.test(place.priceText ?? "")) return "paid";
  return null;
}

// Två prisuppgifter för samma plats får bara slås ihop om de inte motsäger
// varandra. "Gratis" motsäger allt annat; "avgift finns" (utan belopp)
// motsäger varken belopp eller taxa; olika belopp/taxor motsäger varandra.
function priceClaimsConflict(first: string, second: string): boolean {
  if (first === second) return false;
  if (first === "free" || second === "free") return true;
  const kindOf = (claim: string) => claim.split(":")[0];
  if (kindOf(first) === "paid" || kindOf(second) === "paid") return false;
  if (kindOf(first) !== kindOf(second)) return false;
  return true;
}

// Vad säger etiketten om vilken sorts platser kortet har? Allmän parkering är
// den vanliga; "reserverad"/handikapp/MC är specialvarianter.
const RESERVED_LABEL_RE = /reserverad|r[oö]relsehindrad|handikapp|mc[- ]park|knallert|motorcykel/i;
const GENERAL_VARIANT = "Allmän parkering";

// Variantetiketten får inte lunga ut kortet till tre rader: den korta formen
// säger samma sak ("Reserverad p-plats rörelsehindrad" → "rörelsehindrad").
function shortVariantLabel(label: string): string {
  const text = label.trim();
  const key = normalize(text);
  if (!RESERVED_LABEL_RE.test(key)) return GENERAL_VARIANT;
  const who = /r[oö]relsehindrad|handikapp/.test(key) ? "rörelsehindrad" : "MC";
  const when = /endast besök|besoek/.test(key) ? ", endast besök" : /boende/.test(key) ? ", boende" : "";
  return who + when;
}

function variantLabelOf(place: ParkingPlace): string {
  return shortVariantLabel((place.typeLabel || place.name || "").trim());
}

// Laddnätets poster heter sin stolpe eller sitt varumärke, inte anläggningen
// de står vid.
function isChargerSourceRecord(place: ParkingPlace): boolean {
  return place.source === "ocm" || place.source === "nobil";
}

// Ett generiskt etikettnamn är ingen anläggningsidentitet.
const GENERIC_FACILITY_NAME = /^(parkering|parkeringsgarage|laddplats|laddstation|garage|p-hus)[-\s]*\d*$/i;

// En mening ska stå en gång i detaljen. Inläsningen och faktarutan kan annars
// upprepa varandra ord för ord ("Taxan för området gäller …" två gånger).
function stripShownSentences(text: string | undefined, ...shown: Array<string | null | undefined>): string {
  const parts = (text ?? "").split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
  const skip = shown.filter(Boolean).map((part) => (part as string).trim().toLowerCase());
  return parts.filter((part) => !skip.includes(part.toLowerCase())).join(" ");
}

// Stockholm Parkerings notis upprepar taxorna som redan står i "Taxor enligt …"-raden.
// I detaljen visas därför bara källhänvisningen och anläggningsnumret; datat ändras inte.
function detailNoteText(place: ParkingPlace, ...shown: Array<string | null | undefined>): string {
  const note = stripShownSentences(place.note, ...shown);
  if ((place.rateList?.length ?? 0) === 0) return note;
  return note.replace(/^(Pris enligt Stockholm Parkering \(Stockholms stad\) för anläggning [^:]+):.*$/, "$1.");
}

// Antal laddpunkter som källan faktiskt specificerar (summan av kontaktuppgifterna).
function evConnectionTotal(place: ParkingPlace): number {
  return (place.evConnections ?? []).reduce((sum, connection) => sum + (connection.quantity ?? 0), 0);
}

function mergeDuplicateParking(first: ParkingPlace, second: ParkingPlace): ParkingPlace {
  let preferred = parkingRecordScore(second) > parkingRecordScore(first) ? second : first;
  let other = preferred === first ? second : first;
  // Är det ena kortet en allmän plats och det andra en reserverad variant, ska
  // det allmäna ge namn och adress – annars blir en vanlig gatuparkerings rad
  // stående som "Reserverad p-plats" fastän alla platser ryms i kortet.
  if (RESERVED_LABEL_RE.test(normalize(variantLabelOf(preferred))) && !RESERVED_LABEL_RE.test(normalize(variantLabelOf(other)))) {
    const swap = preferred;
    preferred = other;
    other = swap;
  }
  const variantLabels = [...new Set([
    ...(first.mergedVariants ?? [variantLabelOf(first)]),
    ...(second.mergedVariants ?? [variantLabelOf(second)]),
  ])].filter(Boolean).slice(0, 3);
  const merged: ParkingPlace = {
    ...other,
    ...preferred,
    // Garage är den starkare identiteten – en laddplats på garaget gör inte
    // anläggningen till en yta utanför garagefiltret.
    kind: preferred.kind === "garage" || other.kind === "garage" ? "garage" : preferred.kind,
    spaces: Math.max(first.spaces ?? 0, second.spaces ?? 0) || undefined,
    disabledSpaces: Math.max(first.disabledSpaces ?? 0, second.disabledSpaces ?? 0) || undefined,
    mcSpaces: Math.max(first.mcSpaces ?? 0, second.mcSpaces ?? 0) || undefined,
    evSpaces: Math.max(first.evSpaces ?? 0, second.evSpaces ?? 0) || undefined,
    evConnections: (preferred.evConnections?.length ?? 0) >= (other.evConnections?.length ?? 0) ? preferred.evConnections : other.evConnections,
    mergedVariants: variantLabels.length > 1 ? variantLabels : undefined,
    ownCharge: preferred.ownCharge ?? other.ownCharge,
    rateList: preferred.rateList ?? other.rateList,
    rateSource: preferred.rateSource ?? other.rateSource,
    // Underraden berättar vad som finns på platsen i stället för att dölja
    // varianten – "Allmän parkering · Reserverad p-plats rörelsehindrad".
    typeLabel: variantLabels.length > 1 ? variantLabels.join(" \u00b7 ") : (preferred.typeLabel ?? other.typeLabel),
  };
  // Garage är den starkare identiteten även för namnet: en laddstolpe vid
  // Birger Jarlsgatan 6 får inte heta "Laddkoll Riddargatan" i garagelistan.
  // Kallas kortet garage men namnet kommer från laddnätet, och den andra
  // källan har ett eget anläggningsnamn – använd anläggningsnamnet. Aldrig ett
  // namn på en gatans laddplats ("Laddgata …"), som inte är något garage.
  if (merged.kind === "garage" && isChargerSourceRecord(preferred) && !isChargerSourceRecord(other) && !isStreetChargingName(other.name)) {
    const facilityName = (other.name ?? "").trim();
    const facilityAddress = (other.address ?? "").trim();
    if (facilityName.length >= 4 && !GENERIC_FACILITY_NAME.test(facilityName)) {
      merged.name = facilityName;
      if (facilityAddress && facilityAddress !== facilityName) merged.address = facilityAddress;
    }
  }
  // Källorna säger emot varandra om priset – visa osäkert och varna för
  // skyltningen på platsen i stället för att välja en siffra på måfå.
  const firstClaim = claimedPriceState(first);
  const secondClaim = claimedPriceState(second);
  if (firstClaim !== null && secondClaim !== null && priceClaimsConflict(firstClaim, secondClaim)) {
    const noteBase = (merged.note ?? "").trim();
    return {
      ...merged,
      tariff: null,
      free: false,
      priceText: "Pris osäkert – olika prisuppgifter för samma plats",
      note: `${noteBase ? `${noteBase} ` : ""}Pris osäkert: källorna anger olika pris. Skyltningen på platsen gäller alltid.`,
    };
  }
  return merged;
}

function dedupeDisplayParking(places: ParkingPlace[], category: Category) {
  if (!(["all", "garage", "ev"] as Category[]).includes(category)) return places;
  const result: ParkingPlace[] = [];
  const groupedIndexes = new Map<string, number>();
  // Namnbas för varje namligna plats i listan – används för att slå ihop
  // varianter oavsett källa och ordning ("Parkaden", "P-hus Parkaden",
  // "Konserthusgaraget" i flera källor) inom 120 m (200 m mellan garage).
  const nameCandidates: { index: number; baseName: string }[] = [];
  // Samma fullständiga adress + garage = samma parkeringshus, även när källorna
  // ger olika namn ("Q-Park Citygaraget" / "Citygaraget", "Klara Östra Kyrkogata 4"
  // / "Brunkebergsfaret-Stena"). Nyckeln kräver ett husnummer för att inte slå
  // ihop två hus på samma gata.
  const garageAddressIndexes = new Map<string, number[]>();
  const garageAddressKey = (place: ParkingPlace) => {
    if (!(place.kind === "garage" || (place.kind !== "charger" && isGarageName(place.name)))) return "";
    // Källan kan ha lagt adressen i namnfältet ("Klara Östra Kyrkogata 4" med
    // adress "Stockholm") – adressen är ändå samma ställe som grannens adress.
    const candidates = [place.address, isAddressLikeText(place.name) ? place.name : ""];
    for (const candidate of candidates) {
      if (isCoordinateAddress(candidate ?? "")) continue;
      // "Dalagatan 9 · Stockholm" och "Dalagatan 9" är samma garage – det är
      // gatunamnet med husnummer som jämförs, inte hur källan skrivit ort.
      const text = normalize((candidate ?? "").split(" · ")[0]).replace(/[^a-z0-9]+/g, " ").trim();
      if (!/\d/.test(text) || text.length < 8) continue;
      return text;
    }
    return "";
  };
  const relatedNames = (first: string, second: string) =>
    first.startsWith(second) || second.startsWith(first) || first.includes(second) || second.includes(first);

  places.forEach((place) => {
    const baseName = normalize(place.name)
      .replace(/\bplan\s*\d+\b/g, " ")
      .replace(/\b(p[- ]?hus|parkeringshus|parkeringsgarage|garage|parkering|entre|norr|soder|oster|vaster|norra|sodra|ostra|vastra|hotell|hotel)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    // Adressnyckeln registreras först när platsen faktiskt lagts i listan –
    // annars kan en senare namnsläckning göra indexet ogiltigt.
    const addressKey = garageAddressKey(place);
    if (addressKey) {
      for (const index of garageAddressIndexes.get(addressKey) ?? []) {
        const existing = result[index];
        if (!existing || garageAddressKey(existing) !== addressKey) continue;
        // Samma gatuadress är samma garage – men inte över hela regionen, där
        // kan två kommuner ha var sin "Kungsgatan 20".
        if (distanceKm([existing.lat, existing.lng], [place.lat, place.lng]) > 1.2) continue;
        result[index] = mergeDuplicateParking(existing, place);
        return;
      }
    }

    // Officiella gatuföreskrifter är segment av samma gata med egna taxor –
    // de får ALDRIG slås ihop på namn ådet här, utan hanteras av
    // collapseIdenticalEntries (prisclaim-radie) så att t.ex. Holländargatan
    // behåller sina 8 rader i stigande ordning.
    const isOfficialStreetRow = place.source === "stockholm-open-data" && place.kind === "street";

    // 1) Namnsläckning först – ordningsoberoende, så en laddplats på ett garage
    //    och garaget slås ihop oavsett vilken källa som lästes in först.
    if (baseName.length >= 6 && !isOfficialStreetRow) {
      for (const candidate of nameCandidates) {
        if (!relatedNames(candidate.baseName, baseName)) continue;
        const existing = result[candidate.index];
        // Gatans laddplats är en egen identitet: den får inte smältas ner i ett
        // garage, men väl med samma Laddgata från en annan källa – källorna
        // lägger två "Laddgata Hälsingegatan" 230 m från varandra på samma gata.
        if (isOnStreetCharging(place) !== isOnStreetCharging(existing)) continue;
        const sameStreetCharge = isOnStreetCharging(place) && isOnStreetCharging(existing)
          && normalize(place.name) === normalize(existing.name);
        const radius = sameStreetCharge ? 0.4 : existing.kind === "garage" || place.kind === "garage" || isGarageName(existing.name) || isGarageName(place.name) ? 0.2 : 0.12;
        if (distanceKm([existing.lat, existing.lng], [place.lat, place.lng]) > radius) continue;
        result[candidate.index] = mergeDuplicateParking(existing, place);
        // Samma laddplatskoordinater ska fortsätta gruppera mot den sammanslagna posten.
        if ((place.evSpaces ?? 0) > 0) {
          groupedIndexes.set(`ev:${place.lat.toFixed(3)}:${place.lng.toFixed(3)}`, candidate.index);
        }
        return;
      }
    }

    let key: string | null = null;
    if (place.kind === "garage" || category === "garage") {
      key = `garage:${baseName.length > 3 ? baseName : `${place.lat.toFixed(3)}:${place.lng.toFixed(3)}`}`;
    } else if ((place.evSpaces ?? 0) > 0) {
      // Ett laddställe kan vara uppdelat i flera noder inom tiotals meter
      // (en post per kontaktgrupp) – de blir ett kort.
      key = `ev:${place.lat.toFixed(3)}:${place.lng.toFixed(3)}`;
    }

    const existingIndex = key ? groupedIndexes.get(key) : null;
    if (key && existingIndex != null) {
      result[existingIndex] = mergeDuplicateParking(result[existingIndex], place);
      return;
    }
    if (key) groupedIndexes.set(key, result.length);
    if (baseName.length >= 6 && !isOfficialStreetRow) nameCandidates.push({ index: result.length, baseName });
    if (addressKey) {
      const knownIndexes = garageAddressIndexes.get(addressKey) ?? [];
      garageAddressIndexes.set(addressKey, [...knownIndexes, result.length]);
    }
    result.push(place);
  });

  // Extra pass ovanför namnledningen: en laddplats från Nobel/OCM som står vid
  // ett garage blir ett kort med garaget, och två garage med samma gatadress
  // ("Parkaden" / "NK Parkering", Regeringsgatan 47–55) är samma anläggning.
  const merged: ParkingPlace[] = [];
  const garageCells = new Map<string, number[]>();
  const cellOf = (value: number) => Math.floor(value / 0.0025);
  result.forEach((place) => {
    const isGarageRecord = place.kind === "garage" || isGarageName(place.name);
    const isNetworkCharger = place.kind === "charger" && (place.source === "ocm" || place.source === "nobil");
    const addr = normalize(place.address ?? "");
    const hasStreetAddress = /\d/.test(addr) && !/^[-\d.,\s]+$/.test(addr) && addr.length > 4;
    if ((isGarageRecord || isNetworkCharger) && (isNetworkCharger || isGarageRecord)) {
      const clat = cellOf(place.lat);
      const clng = cellOf(place.lng);
      let absorbedInto: number | null = null;
      for (let dl = -1; dl <= 1 && absorbedInto == null; dl++) {
        for (let dn = -1; dn <= 1 && absorbedInto == null; dn++) {
          const cell = garageCells.get(`${clat + dl}:${clng + dn}`);
          if (!cell) continue;
          for (const index of cell) {
            const existing = merged[index];
            if (distanceKm([existing.lat, existing.lng], [place.lat, place.lng]) > 0.16) continue;
            const existingGarage = existing.kind === "garage" || isGarageName(existing.name);
            const sameAddress = hasStreetAddress && normalize(existing.address ?? "") === addr && /\d/.test(normalize(existing.address ?? ""));
            if (isNetworkCharger && existingGarage && !isOnStreetCharging(place) && !isOnStreetCharging(existing)) { absorbedInto = index; break; }
            if (isGarageRecord && (existing.kind === "charger" || (sameAddress && (existing.kind === "garage" || isGarageName(existing.name))))) { absorbedInto = index; break; }
          }
          if (absorbedInto != null) break;
        }
      }
      if (absorbedInto != null) {
        merged[absorbedInto] = mergeDuplicateParking(merged[absorbedInto], place);
        return;
      }
    }
    if (isGarageRecord || isNetworkCharger) {
      const key = `${cellOf(place.lat)}:${cellOf(place.lng)}`;
      const cell = garageCells.get(key);
      if (cell) cell.push(merged.length); else garageCells.set(key, [merged.length]);
    }
    merged.push(place);
  });

  return merged;
}

// Flera källposter kan beskriva samma gatusnutt med identiskt namn och adress
// (t.ex. två föreskriftsrader på samma gata). I listan visas de som en rad.
// Gatuadress utan husnummer – "Holländargatan 4" och "Holländargatan 12" är
// samma gata för dubblett-/kontrastgruppering. Koordinatadresser rörs inte.
function streetNameOfAddress(address: string) {
  const value = normalize(address ?? "");
  if (!value || /^[-\d.]+,\s*[-\d.]+$/.test(value)) return value;
  return value.replace(/\s+\d+(?:\s*[-–]\s*\d+)*.*$/, "").trim();
}

function collapseIdenticalEntries(places: ParkingPlace[]) {
  const result: ParkingPlace[] = [];
  const seenIndexes = new Map<string, number[]>();
  // Ursprungsposten för varje kort, så att sammanslagningen håller sig inom
  // en verklig sträcka i stället för att kedja längs en hel gata.
  const streetAnchors = new Map<number, [number, number]>();

  places.forEach((place) => {
    const isStreetRow = place.kind === "street";
    // Officiella föreskrifter kan variera i citat och text mellan segment av
    // samma gata utan att påståendet om priset ändras – gruppera på själva
    // prisuppgiften (claim). Däremot är allmän parkering, handikapp och MC på
    // samma sträcka tre rader av *en* plats (Gustav Adolfs torg ×3) – fordonet
    // står inte i nyckeln, så varianterna blir ett kort som räknar upp vad som
    // finns där.
    const priceKey = place.free ? "free" : place.tariff != null ? `t${place.tariff}` : `u:${normalize(place.priceText).slice(0, 24)}`;
    // "Avgiftsfri" är ett eget påstående som aldrig får dränkas av en taxa –
    // ett gratiskort och ett skattat kort på samma gata är olika platser.
    const key = isStreetRow
      ? `street|${streetNameOfAddress(place.address) || normalize(place.name)}|${place.free ? "free" : "paid"}|${place.free ? "" : priceKey}`
      : `${normalize(place.name)}|${normalize(place.address)}`;
    // Identisk prisuppgift på samma gata är verkliga dubbletter (även olika
    // husnummer) och slås ihop inom 400 m. Skilda taxor ger egen nyckel och
    // alltså egna kort – zongrenserna längs en gata är verkliga.
    const chargingHere = place.kind === "charger" || (place.evSpaces ?? 0) > 0 || isChargingFacility(place);
    // Två källor om *samma* garage kan ha punkten några hundra meter isär –
    // stadens register sätter den vid infarten, laddnätet vid stolpen och
    // OpenStreetMap mitt i huset. Exakt samma anläggningsnamn (inte ett generiskt
    // namn som "Parkering", och ingen gatrad) är då samma plats: utan den bredare
    // radien blir dubbletten kvar – Robins "Viking P-Hus" gav två kort.
    const sameFacility = !isStreetRow && !chargingHere && place.kind === "garage"
      && (place.name ?? "").trim().length >= 6 && !GENERIC_FACILITY_NAME.test(place.name ?? "");
    const radiusKm = isStreetRow ? 0.4 : chargingHere ? 0.12 : sameFacility ? 0.5 : 0.06;
    const candidates = seenIndexes.get(key);
    if (candidates) {
      for (const index of candidates) {
        const existing = result[index];
        // Nyckeln bär redan namnet; här kontrolleras att motparten också är ett
        // garage utan ladduppgift, så att anläggningar med egna stolpar hålls
        // isär av den korta radien och två olika hus inte smälter samman.
        if (sameFacility) {
          const existingCharging = existing.kind === "charger" || (existing.evSpaces ?? 0) > 0 || isChargingFacility(existing);
          if (existing.kind !== "garage" || existingCharging) continue;
        }
        // Radie mäts från klustrets första post – annars kan en sex kilometer
        // lång gata kedje-smältas till ett enda kort och dom verkliga
        // segmenten försvinner.
        const anchor = streetAnchors.get(index) ?? [existing.lat, existing.lng];
        if (distanceKm(anchor, [place.lat, place.lng]) > radiusKm) continue;
        if (distanceKm([existing.lat, existing.lng], [place.lat, place.lng]) > radiusKm) continue;
        result[index] = mergeDuplicateParking(existing, place);
        return;
      }
    }
    seenIndexes.set(key, [...(candidates ?? []), result.length]);
    streetAnchors.set(result.length, [place.lat, place.lng]);
    result.push(place);
  });

  return mergeConflictingTariffSegments(result);
}

// Holländargatan står med sju kort i rad – "Taxa 2", "Pris osäkert", "Taxa 3 –
// just nu gratis" – för korta gatusnuttar som källan placerar inom tio-tals
// meter från varandra. För två *olika taxor* på samma snutt finns ingen
// verifierad gräns, så de blir ett kort med ärlig "Pris osäkert"-text i stället
// för motsägelsefulla rader. Avgiftsfria platser rörs aldrig: de är inga
// taxekonader.
function mergeConflictingTariffSegments(places: ParkingPlace[]): ParkingPlace[] {
  const kept: ParkingPlace[] = [];
  const byStreet = new Map<string, number[]>();
  const streetKeyOf = (place: ParkingPlace) => (place.kind === "street" && isTariffId(place.tariff)
    ? `${streetNameOfAddress(place.address) || normalize(place.name)}`
    : null);
  const CELL = 0.0009; // ~100 m
  const cellOf = (value: number) => Math.round(value / CELL);
  places.forEach((place) => {
    const street = streetKeyOf(place);
    if (!street) {
      kept.push(place);
      return;
    }
    const clat = cellOf(place.lat);
    const clng = cellOf(place.lng);
    for (let dLat = -1; dLat <= 1; dLat += 1) {
      for (let dLng = -1; dLng <= 1; dLng += 1) {
        for (const index of byStreet.get(`${street}|${clat + dLat}:${clng + dLng}`) ?? []) {
          const existing = kept[index];
          if (!isTariffId(existing.tariff) || existing.tariff === place.tariff) continue;
          if (distanceKm([existing.lat, existing.lng], [place.lat, place.lng]) > 0.1) continue;
          kept[index] = {
            ...mergeDuplicateParking(existing, place),
            tariff: null,
            free: false,
            priceText: `Pris osäkert – samma sträcka är taxerad taxa ${existing.tariff} och taxa ${place.tariff}`,
            note: `${(existing.note ?? "").trim()} Pris osäkert: föreskrifter för samma sträcka anger taxa ${existing.tariff} och taxa ${place.tariff}. Kontrollera aktuell skyltning på plats.`,
          };
          return;
        }
      }
    }
    const cell = `${street}|${clat}:${clng}`;
    byStreet.set(cell, [...(byStreet.get(cell) ?? []), kept.length]);
    kept.push(place);
  });
  return kept;
}

// A street-name search can span tariff zones (Holländargatan has current public
// records for both tariff 2 and 3). Do not collapse that street-wide result to one
// guessed fee: mark the searched records uncertain while keeping geometric records.
// Två föreskrifter för samma gatunamn är bara ett verkligt motsegande om de
// gäller samma sträcka. En sex kilometer lang Sveavägen hartaxa 1, 2 och 3 –
// varje segment har sin officiella taxa och ska visa den, inte "Pris osäkert".
const CONFLICT_CELL_LAT = 0.0015; // ca 165 m
const CONFLICT_CELL_LNG = 0.002;  // ca 115 m vid 59.3°N
const CONFLICT_MATCH_KM = 0.16;

// Gatuplatser utan eget pris, men inom stadens taxeområde: taxan för punkten är
// stadens egen uppgift – samma källa som används för en klickad position på kartan.
// Endast gatuparkering får låna taxan; garage och ytor har sin egen avgift eller
// lämnas orörda (se cleanParkingPlaces). Föreskrifter från stadens öppna data
// skrivs aldrig om här – de är redan aukoritativa.
function applyStreetTariffFallback(places: ParkingPlace[]): ParkingPlace[] {
  return places.map((place) => {
    if (place.kind !== "street") return place;
    if (place.free || isTariffId(place.tariff)) return place;
    if (place.source === "stockholm-open-data") return place;
    const text = (place.priceText ?? "").trim();
    // Har platsen redan ett belopp (t.ex. ett OSM-citat) gäller det, inte taxan.
    if (text && !/pris ej|ej rapporterat|pris saknas/i.test(text)) return place;
    const lookup = tariffAtPosition([place.lat, place.lng]);
    if (!lookup) return place;
    return {
      ...place,
      tariff: lookup.tariff,
      priceText: `Taxa ${lookup.tariff} enligt Stockholms stads taxeområde`,
      note: `${(place.note ?? "").trim()} Taxa ${lookup.tariff} gäller för gatuparkeringen här enligt Stockholms stads taxeområde${lookup.street ? ` (gatumarkeringen för ${lookup.street})` : ""}. Kontrollera alltid skylten på plats.`.trim(),
    };
  });
}

function markConflictingStreetRates(places: ParkingPlace[]): ParkingPlace[] {
  const keyFor = (place: ParkingPlace) => {
    if (place.source !== "stockholm-open-data" || place.kind !== "street") return null;
    const vehicle = (place.mcSpaces ?? 0) > 0 ? "mc" : (place.disabledSpaces ?? 0) > 0 ? "disabled" : "general";
    return `${streetNameOfAddress(place.address)}|${vehicle}`;
  };
  const rateFor = (place: ParkingPlace) => (place.free ? "free" : place.tariff == null ? `unknown:${normalize(place.priceText)}` : `tariff:${place.tariff}`);
  // Indexera på gata + fordon + rutnätscell så att bara grannar jämförs.
  const cells = new Map<string, number[]>();
  const cellKey = (place: ParkingPlace) => `${Math.round(place.lat / CONFLICT_CELL_LAT)}:${Math.round(place.lng / CONFLICT_CELL_LNG)}`;
  places.forEach((place, index) => {
    const key = keyFor(place);
    if (!key) return;
    const cell = `${key}|${cellKey(place)}`;
    const bucket = cells.get(cell);
    if (bucket) bucket.push(index);
    else cells.set(cell, [index]);
  });
  const conflicts = new Map<number, Set<string>>();
  places.forEach((place, index) => {
    const key = keyFor(place);
    if (!key) return;
    const own = rateFor(place);
    if (own.startsWith("unknown:")) return;
    const lat = Math.round(place.lat / CONFLICT_CELL_LAT);
    const lng = Math.round(place.lng / CONFLICT_CELL_LNG);
    const others = new Set<string>();
    for (let dLat = -1; dLat <= 1; dLat += 1) {
      for (let dLng = -1; dLng <= 1; dLng += 1) {
        const bucket = cells.get(`${key}|${lat + dLat}:${lng + dLng}`);
        if (!bucket) continue;
        for (const otherIndex of bucket) {
          if (otherIndex === index) continue;
          const other = places[otherIndex];
          const otherRate = rateFor(other);
          if (otherRate === own || otherRate.startsWith("unknown:")) continue;
          if (distanceKm([place.lat, place.lng], [other.lat, other.lng]) > CONFLICT_MATCH_KM) continue;
          others.add(otherRate);
        }
      }
    }
    if (others.size > 0) conflicts.set(index, new Set([own, ...others]));
  });
  if (conflicts.size === 0) return places;
  return places.map((place, index) => {
    const rates = conflicts.get(index);
    if (!rates) return place;
    const labels = [...rates].map((rate) => (rate === "free" ? "avgiftsfri" : rate.startsWith("tariff:") ? `taxa ${rate.slice(7)}` : "uppgift utan taxa"));
    return {
      ...place,
      tariff: null,
      free: false,
      priceText: "Pris osäkert – olika taxeuppgifter för sträckan",
      note: `${place.note} Pris osäkert: föreskrifter för samma sträcka anger ${labels.join(" och ")}. Kontrollera aktuell skyltning på plats.`,
    };
  });
}

const STREET_RULE_CELL_DEGREES = 0.002; // ca 220 m – större än sökradien nedan
const STREET_RULE_MATCH_KM = 0.08;

// Kopplar OSM-poster utan adress till närmaste gatu-föreskrift. Föreskrifterna läggs i ett
// rutnät så att varje post bara jämförs med gatorna i sin närhet – annars blir det
// hundra miljoner avståndsberäkningar när hela datasetet är laddat.
function addNearbyStreetAddresses(places: ParkingPlace[]): ParkingPlace[] {
  const streetRules = places.filter((place) => place.source === "stockholm-open-data" && place.kind === "street" && !/^[-\d.]+,\s*[-\d.]+$/.test(place.address));
  if (streetRules.length === 0) return places;

  const ruleCells = new Map<string, ParkingPlace[]>();
  streetRules.forEach((rule) => {
    const key = `${Math.floor(rule.lat / STREET_RULE_CELL_DEGREES)}:${Math.floor(rule.lng / STREET_RULE_CELL_DEGREES)}`;
    const bucket = ruleCells.get(key);
    if (bucket) bucket.push(rule);
    else ruleCells.set(key, [rule]);
  });

  let changed = false;
  const enriched = places.map((place) => {
    if (place.source !== "osm" || !/^[-\d.]+,\s*[-\d.]+$/.test(place.address)) return place;
    const centreLat = Math.floor(place.lat / STREET_RULE_CELL_DEGREES);
    const centreLng = Math.floor(place.lng / STREET_RULE_CELL_DEGREES);
    let nearestStreet: ParkingPlace | undefined;
    let nearestKm = Number.POSITIVE_INFINITY;

    for (let latOffset = -1; latOffset <= 1; latOffset += 1) {
      for (let lngOffset = -1; lngOffset <= 1; lngOffset += 1) {
        const bucket = ruleCells.get(`${centreLat + latOffset}:${centreLng + lngOffset}`);
        if (!bucket) continue;
        bucket.forEach((rule) => {
          const km = distanceKm([place.lat, place.lng], [rule.lat, rule.lng]);
          if (km < nearestKm) {
            nearestKm = km;
            nearestStreet = rule;
          }
        });
      }
    }

    if (!nearestStreet || nearestKm > STREET_RULE_MATCH_KM) return place;
    changed = true;
    return {
      ...place,
      address: `Nära ${nearestStreet.address}`,
      area: nearestStreet.area,
    };
  });

  return changed ? enriched : places;
}

// Små SVG-flaggor (emoji-flaggor syns som bokstäver i Windows).
function FlagSE() {
  return (
    <svg viewBox="0 0 16 10" width="18" height="12" aria-hidden="true">
      <rect width="16" height="10" fill="#006AA7" />
      <rect x="5" width="2" height="10" fill="#FECC02" />
      <rect y="4" width="16" height="2" fill="#FECC02" />
    </svg>
  );
}

function FlagGB() {
  return (
    <svg viewBox="0 0 60 40" width="18" height="12" aria-hidden="true">
      <rect width="60" height="40" fill="#012169" />
      <path d="M0 0l60 40M60 0L0 40" stroke="#fff" strokeWidth="8" />
      <path d="M0 0l60 40M60 0L0 40" stroke="#C8102E" strokeWidth="3" />
      <path d="M30 0v40M0 20h60" stroke="#fff" strokeWidth="13" />
      <path d="M30 0v40M0 20h60" stroke="#C8102E" strokeWidth="8" />
    </svg>
  );
}

function App() {
  const mapNodeRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const mapReadyRef = useRef(false);
  // HTML-markörer per lager – synkas mot önskat tillstånd utan att flimra.
  const parkingMarkersRef = useRef(new Map<string, MapLibreMarker>());
  const placeByIdRef = useRef(new Map<string, ParkingPlace>());
  const streetPlaceByIdRef = useRef(new Map<string, ParkingPlace>());
  const clickMarkerRef = useRef<MapLibreMarker | null>(null);
  const searchMarkerRef = useRef<MapLibreMarker | null>(null);
  const parkedCarMarkerRef = useRef<MapLibreMarker | null>(null);
  const userMarkerRef = useRef<MapLibreMarker | null>(null);
  const lastGeocodeRef = useRef(0);
  // Gör att ett sent svar på en gammal sökterm inte skriver över en nyare sökning.
  const geocodeRequestRef = useRef(0);
  const lastMcFitCountRef = useRef(0);
  const routeInfoRef = useRef<RouteInfo | null>(null);
  const lastRerouteRef = useRef(0);
  const lastPosRef = useRef<LatLng | null>(null);
  const headingRef = useRef(0);
  const drivingZoomRef = useRef<number>(readDrivingZoom());
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const installActionRef = useRef<HTMLButtonElement>(null);
  const loadedGlobalRulesRef = useRef(new Set<OfficialRule>());
  const globalRuleCountsRef = useRef(new Map<OfficialRule, number>());
  const loadedGlobalOsmRef = useRef(new Set<"garage" | "free">());

  const [allParking, setAllParking] = useState<ParkingPlace[]>(() => [...LOCAL_PARKING, ...STOCKHOLM_HUBS]);
  // Ett pass = en dataset. När startköret är klart fryses mängden, så att inga
  // schemalagda bakgrundskontroller får rubrik, "Visa fler" och antalet synliga
  // kort att glida isär mitt under passet. Endast en uttrycklig handling –
  // "Hämta" i kartvyn – tar in fler platser och fryser sedan igen.
  const datasetFrozenRef = useRef(false);
  const setBackgroundParking = useCallback((updater: (previous: ParkingPlace[]) => ParkingPlace[]) => {
    if (datasetFrozenRef.current) return;
    setAllParking(updater);
  }, []);
  // Alla snabbfilter kan vara aktiva samtidigt och kombineras med AND-logik
  // (t.ex. Garage+Elbil, Gata+Elbil). Tom array = inga filter (Alla).
  const [activeFilters, setActiveFilters] = useState<Category[]>([]);
  const [selectedArea, setSelectedArea] = useState("all");
  const [query, setQuery] = useState("");
  // Textfiltret som faktiskt används i listan. Adressval sätter bara "query" (fältet)
  // så att områdesgränsen filtrerar i stället för texten på adressen.
  const [queryFilter, setQueryFilter] = useState("");
  const [serviceTonightOnly, setServiceTonightOnly] = useState(false);
  const [residentDistrict, setResidentDistrict] = useState("all");
  const [evMinPower, setEvMinPower] = useState(0);
  const [evConnector, setEvConnector] = useState<EvConnectorFilter>("all");
  const [calcTariff, setCalcTariff] = useState<TariffId>(3);
  // Kalkylatorn står på Stockholms tid – även för en besökare i annan tidszon.
  const [calcStartInput, setCalcStartInput] = useState(() => toLocalDateTimeInput(stockholmNow()));
  const [calcEndInput, setCalcEndInput] = useState(() => toLocalDateTimeInput(new Date(stockholmNow().getTime() + 3 * 60 * 60 * 1000)));
  const [searchLocations, setSearchLocations] = useState<SearchLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const [areaLoading, setAreaLoading] = useState(false);
  const [warmLoading, setWarmLoading] = useState(false);
  // Startdatan (infartsparkeringar + förpaketerad OSM) hämtas i bakgrunden.
  // Räknaren visar "Hämtar" tills den är klar, så att antalet platser inte
  // ändras under användarens ögon efter att siffran redan visats.
  const [bootLoading, setBootLoading] = useState(true);
  // Språkbytes sker utan omladdning (se i18n.setLang). Denna tick tvingar fram en
  // render så att flaggtext, datumformatering och översatta knappar uppdateras,
  // medan filter, scroll, karta och hämtad data finns kvar intakta.
  const [langTick, setLangTick] = useState(0);
  useEffect(() => {
    const bump = () => setLangTick((tick) => tick + 1);
    window.addEventListener("parksthlm-lang", bump);
    return () => window.removeEventListener("parksthlm-lang", bump);
  }, []);
  const userPanRef = useRef(false);
  const [selectedParking, setSelectedParking] = useState<ParkingPlace | null>(null);
  const [selectedZone, setSelectedZone] = useState<TariffId | null>(null);
  const [userPosition, setUserPosition] = useState<LatLng | null>(null);
  const [searchPosition, setSearchPosition] = useState<LatLng | null>(null);
  // När sökningen bara ger en delträff är ankarplatsen en träff, inte en
  // adress – då får referensen heta det den är.
  const [distanceFromHit, setDistanceFromHit] = useState(false);
  const [areaScope, setAreaScope] = useState<AreaScope | null>(null);
  const [limitToArea, setLimitToArea] = useState(false);
  const [viewCenter, setViewCenter] = useState<LatLng>(STOCKHOLM_CENTER);
  const [mapZoom, setMapZoom] = useState(13);
  const [mapReady, setMapReady] = useState(false);
  const [mapUnsupported, setMapUnsupported] = useState(false);
  // 3D-perspektiv som Google Maps/Waze i körläge. Kan stängas av till platt 2D i Profil.
  const [map3dEnabled, setMap3dEnabled] = useState(() => readMap3dEnabled());
  const map3dRef = useRef(map3dEnabled);
  const [locating, setLocating] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [panelOpen, setPanelOpen] = useState(false);
  // Mobil: sökpanelen glider upp när man panorrerar kartan så att kartan får hela skärmen.
  // Pilen som ligger kvar högst upp öppnar panelen igen.
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // På mobil ryms inte hela kalkylatorn tillsammans med listan, därför är
  // Från/Till och områdeihopparen ihopfällda från början – taxorna och svaret
  // syns alltid, och "Tid och område" fäller ut resten.
  const [taxorDetails, setTaxorDetails] = useState(() => typeof window === "undefined" || window.innerWidth >= 1000);
  const [infoOpen, setInfoOpen] = useState(false);
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [navTarget, setNavTarget] = useState<ParkingPlace | null>(null);
  // Apple Maps erbjuds bara på iPhone/iPad i webbläsaren, inte i den inbyggda appen.
  const showApple = isIosDevice() && !isNativeApp();
  const [offlineReady, setOfflineReady] = useState(localStorage.getItem("parksthlm-offline-ready") === "true");
  const [offlineDialogOpen, setOfflineDialogOpen] = useState(false);
  const [offlineTiles, setOfflineTiles] = useState<string[]>([]);
  const [offlineProgress, setOfflineProgress] = useState<{ cached: number; total: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeAction, setNoticeAction] = useState<NoticeAction | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const offlineDownloadRef = useRef(false);
  const [canInstall, setCanInstall] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [pwaInstallOpen, setPwaInstallOpen] = useState(false);
  const [installPlatform, setInstallPlatform] = useState<InstallPlatform | null>(null);
  const [manualInstallHelp, setManualInstallHelp] = useState(false);
  const [favorites, setFavorites] = useState<ParkingPlace[]>(() => readLocalStorage(FAVORITES_STORAGE_KEY, []));
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  // P-skiva: nedräkning som överlever omladdning. Varning 10 min innan, notis när tiden går ut.
  const [discTimer, setDiscTimer] = useState<DiscTimer | null>(() => readLocalStorage<DiscTimer | null>(DISC_TIMER_STORAGE_KEY, null));
  const [discEnabled, setDiscEnabled] = useState(readDiscEnabled);
  const [discMinutes, setDiscMinutes] = useState(120);
  // Rutan är ihopfälld tills man trycker på P-skiveknappen. En pågående nedräkning
  // visas ändå, så att tiden inte kan glömmas bort i en stängd ruta.
  const [discOpen, setDiscOpen] = useState(false);
  const discWarnedRef = useRef<number | null>(null);
  const discFiredRef = useRef<number | null>(null);
  const [parkedCar, setParkedCar] = useState<ParkedCar | null>(() => normalizeParkedCar(readLocalStorage<ParkedCar | null>(PARKED_CAR_STORAGE_KEY, null)));
  const [parkedCarOpen, setParkedCarOpen] = useState(false);
  const [parkedCarEditing, setParkedCarEditing] = useState(false);
  const [parkedCarNote, setParkedCarNote] = useState("");
  const [parkedCarSpot, setParkedCarSpot] = useState("");
  const [vehicleProfile, setVehicleProfile] = useState<VehicleProfile>(() => readLocalStorage(VEHICLE_PROFILE_STORAGE_KEY, "car"));
  const [vehicleProfileDraft, setVehicleProfileDraft] = useState<VehicleProfile>(() => readLocalStorage(VEHICLE_PROFILE_STORAGE_KEY, "car"));
  const [vehicleProfileOpen, setVehicleProfileOpen] = useState(false);
  const [vehicleReg, setVehicleReg] = useState(() => readLocalStorage(VEHICLE_REG_STORAGE_KEY, ""));
  const [vehicleRegDraft, setVehicleRegDraft] = useState(() => readLocalStorage(VEHICLE_REG_STORAGE_KEY, ""));

  // Nya states för Dark Mode, Kartklick och Sökförslag
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("parksthlm-dark") === "true");
  const [clickedPosition, setClickedPosition] = useState<LatLng | null>(null);
  const [clickedAddress, setClickedAddress] = useState<string | null>(null);
  const [clickedLoading, setClickedLoading] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [resultSort, setResultSort] = useState<ResultSort>("distance");
  const [resultWindow, setResultWindow] = useState({ key: "", limit: RESULTS_PAGE_SIZE });
  // Tickar medan en bil är sparad så att nedräkningen och påminnelsen följer klockan.
  const [clock, setClock] = useState(() => Date.now());
  const parkingReminderFiredRef = useRef<number | null>(null);
  const serviceReminderFiredRef = useRef<number | null>(null);

  useEffect(() => {
    routeInfoRef.current = routeInfo;
  }, [routeInfo]);

  useEffect(() => {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
  }, [favorites]);

  useEffect(() => {
    if (parkedCar) localStorage.setItem(PARKED_CAR_STORAGE_KEY, JSON.stringify(parkedCar));
    else localStorage.removeItem(PARKED_CAR_STORAGE_KEY);
  }, [parkedCar]);

  useEffect(() => {
    if (discTimer) localStorage.setItem(DISC_TIMER_STORAGE_KEY, JSON.stringify(discTimer));
    else localStorage.removeItem(DISC_TIMER_STORAGE_KEY);
  }, [discTimer]);

  // Vald P-skivetid följer platsens maxtid när ett nytt platskort öppnas.
  useEffect(() => {
    if (selectedParking) setDiscMinutes(selectedParking.maxMinutes ?? 120);
    setDiscOpen(false);
  }, [selectedParking?.id]);

  // Klockan som nedräkningen, påminnelsen och Städnatt-filtret räknar mot.
  // Utan sparad bil tickar den glesare – då behövs bara dagsaktuella servicetider.
  useEffect(() => {
    const intervalMs = parkedCar || discTimer ? 20_000 : serviceTonightOnly ? 60_000 : 0;
    if (!intervalMs) return;
    const timer = window.setInterval(() => setClock(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [parkedCar, discTimer, serviceTonightOnly]);

  // Poster från äldre tolkningar av föreskriftsdatan läses aldrig mer men tar lagring –
  // rensa dem en gång per start i stället för att låta dem ligga kvar. Detsamma gäller
  // IndexedDB-lagrets formatversion (stora JSON-cachar bor där, inte i localStorage).
  useEffect(() => {
    void ensureIdbVersion();
    const prefix = "parksthlm-stockholm-open-data-";
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const versionInKey = Number(key.match(/-all-v(\d+)$/)?.[1] ?? Number.NaN);
      if (Number.isFinite(versionInKey)) {
        if (versionInKey !== OFFICIAL_DATA_CACHE_VERSION) localStorage.removeItem(key);
        continue;
      }
      try {
        const parsed = JSON.parse(localStorage.getItem(key) ?? "") as { version?: number };
        if (parsed.version !== OFFICIAL_DATA_CACHE_VERSION) localStorage.removeItem(key);
      } catch {
        localStorage.removeItem(key);
      }
    }
  }, []);

  const parkedCarTariff = parkedCar && isTariffId(parkedCar.tariff) ? parkedCar.tariff : null;
  // Taxemotorn läser klockslag, inte tidpunkter: allt "just nu" måste vara
  // Stockholms tid, annars visar en resenär fel avgift och fel "gratis nu".
  const wallNow = useMemo(() => toStockholmWallClock(clock), [clock]);
  const parkedCarMoment = wallNow;
  const parkedCarPrice = useMemo(
    () => (parkedCarTariff ? getCurrentPrice(parkedCarTariff, parkedCarMoment) : null),
    [parkedCarMoment, parkedCarTariff],
  );
  const parkedCarChange = useMemo(
    () => (parkedCarTariff ? nextPriceChange(parkedCarTariff, parkedCarMoment) : null),
    [parkedCarMoment, parkedCarTariff],
  );
  // Bara taxor med en gratisperiod har något att påminna om.
  const parkedCarFreeBoundary = useMemo(
    () => (parkedCarTariff ? nextFreeBoundary(parkedCarTariff, parkedCarMoment) : null),
    [parkedCarMoment, parkedCarTariff],
  );
  const parkedCarStatus = useMemo(() => {
    if (!parkedCar) return null;
    if (!parkedCarPrice) {
      return parkedCar.priceLabel
        ? "Fast avgift enligt platsen – kontrollera skyltningen på gatan."
        : "Taxan är inte karterad här – kontrollera skyltningen på gatan.";
    }
    if (!parkedCarChange) return "Samma avgift dygnet runt.";
    const when = `${formatClock(parkedCarChange.at)} om ${formatDuration(parkedCarChange.at.getTime() - wallNow.getTime())}`;
    if (parkedCarPrice.amount === 0) return `Avgift ${parkedCarChange.amount} kr/tim börjar ${when}.`;
    if (parkedCarChange.amount === 0) return `Gratis parkering från ${when}.`;
    return `Avgiften ändras till ${parkedCarChange.amount} kr/tim ${when}.`;
  }, [parkedCar, parkedCarChange, parkedCarPrice, wallNow]);

  // Synka Dark Mode i DOM:en
  useEffect(() => {
    localStorage.setItem("parksthlm-dark", String(darkMode));
    if (darkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    // Håll webbläsarens/telefonens färg överens med appens tema.
    document.querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", darkMode ? "#0b1119" : "#1266ee");
  }, [darkMode]);

  // Den inbyggda appens statusrad: text som syns mot kartan i valt tema.
  useEffect(() => {
    void setNativeStatusBar(darkMode);
  }, [darkMode]);

  // Android WebView skalar all text med telefonens textstorlek. Menyns korta
  // hjälpetiketter ska behålla sin kompakta storlek även vid 200 %, annars klipps
  // de och menyraden tappar formen. Mät skalan och kompensera i CSS.
  useEffect(() => {
    const updateTextScale = () => {
      const probe = document.createElement("span");
      probe.textContent = "M";
      probe.style.cssText =
        "position:absolute;left:-9999px;top:0;font-size:100px;line-height:1;visibility:hidden;pointer-events:none;";
      document.body.appendChild(probe);
      const height = probe.getBoundingClientRect().height;
      probe.remove();
      const scale = height > 0 ? height / 100 : 1;
      document.documentElement.style.setProperty("--app-text-scale", String(scale));
    };
    updateTextScale();
    window.addEventListener("resize", updateTextScale);
    return () => window.removeEventListener("resize", updateTextScale);
  }, []);

  // Skalet runt webbvyn i den inbyggda appen: startbilden tas bort när appen är redo.
  useEffect(() => {
    void initNativeShell();
  }, []);

  // Skapa virtuell parkeringsplats för klickad koordinat för rutt/navigering
  const clickedPlace = useMemo<ParkingPlace | null>(() => {
    if (!clickedPosition) return null;
    const tariffLookup = tariffAtPosition(clickedPosition);
    return {
      id: "clicked-pos",
      name: clickedAddress || "Vald kartposition",
      address: clickedAddress ? `${clickedPosition[0].toFixed(5)}, ${clickedPosition[1].toFixed(5)}` : "Position på kartan",
      area: tariffLookup ? `Stockholm · Taxa ${tariffLookup.tariff}` : "Stockholm",
      lat: clickedPosition[0],
      lng: clickedPosition[1],
      kind: "street",
      tariff: tariffLookup?.tariff ?? null,
      free: false,
      priceText: tariffLookup ? getCurrentPrice(tariffLookup.tariff).label : "Pris ej verifierat",
      note: tariffLookup
        ? tariffLookup.street
          ? `Taxa ${tariffLookup.tariff} enligt gatumarkeringen för ${tariffLookup.street}. Kontrollera alltid skylten på plats.`
          : `Taxa ${tariffLookup.tariff} enligt Stockholms stads taxeområde för den här punkten. Kontrollera alltid skylten på plats.`
        : "Punkten ligger utanför de karterade taxeområdena. Kontrollera alltid skyltar och betalningsapp på plats.",
      source: "local"
    };
  }, [clickedPosition, clickedAddress]);
  const clickedNavigation = clickedPlace ? navigationLinks(clickedPlace.lat, clickedPlace.lng) : null;
  const clickedTariff = clickedPlace?.tariff ?? null;

  const showNotice = useCallback((message: string, action: NoticeAction | null = null) => {
    setNotice(message);
    setNoticeAction(action);
    // En notis med åtgärd ligger kvar lite längre, så att Ångra hinns med.
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      setNoticeAction(null);
      noticeTimerRef.current = null;
    }, action ? 6500 : 3600);
  }, []);

  const hideNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(null);
    setNoticeAction(null);
  }, []);

  // Det finns ingen serverbaserad push i den här versionen, så påminnelsen skapas medan
  // appen körs. På webben blir den en webbläsarnotis, i den inbyggda appen en riktig
  // systemnotis från iOS (se src/native.ts).
  const notifyParkedCar = useCallback((message: string, tag: string) => {
    showNotice(message);
    void showNotification("Din parkerade bil", message, tag);
  }, [showNotice]);

  // Påminnelse: avgiftsändringar som rör gratis parkering är de som betyder något –
  // antingen att gratisperioden tar slut eller att den börjar.
  useEffect(() => {
    if (!parkedCar?.reminder || !parkedCarTariff) return;
    const lead = reminderLeadOf(parkedCar);
    const now = wallNow;
    const boundary = nextFreeBoundary(parkedCarTariff, now);
    if (!boundary) return;
    const minutesLeft = (boundary.at.getTime() - now.getTime()) / 60_000;
    if (minutesLeft > lead || minutesLeft < 0) return;
    if (parkingReminderFiredRef.current === boundary.at.getTime()) return;
    parkingReminderFiredRef.current = boundary.at.getTime();
    const message = boundary.amount === 0
      ? `Gratis parkering från ${formatClock(boundary.at)}.`
      : `Avgiften börjar ${formatClock(boundary.at)} med ${boundary.amount} kr/tim – flytta bilen eller betala.`;
    notifyParkedCar(message, "parksthlm-parked-car");
  }, [notifyParkedCar, parkedCar, parkedCarTariff, wallNow]);

  const fetchNearbyOsmParking = useCallback(async (scope: AreaScope) => {
    const [lat, lng] = scope.center;
    const radiusMeters = Math.round(scope.radiusKm * 1000);
    const cacheKey = `parksthlm-osm-nearby-${lat.toFixed(3)}-${lng.toFixed(3)}-${Math.round(radiusMeters / 250) * 250}`;
    const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[] }>(cacheKey);
    if (cached && Array.isArray(cached.places) && Date.now() - cached.timestamp < 6 * 60 * 60 * 1000) {
      setAllParking((previous) => mergePlacesById(previous, cached.places));
      return;
    }
    if (!navigator.onLine) return;
    const around = `around:${radiusMeters},${lat},${lng}`;
    const query = `[out:json][timeout:25];(nwr["amenity"="parking"](${around});nwr["amenity"="parking_entrance"](${around});nwr["amenity"="parking_space"](${around});nwr["amenity"="charging_station"](${around}););out center tags;`;
    const payload = await fetchOverpass(query);
    const byId = new Map<string, ParkingPlace>();
    parseOsmParking(payload).forEach((place) => byId.set(place.id, place));
    const places = [...byId.values()];
    setAllParking((previous) => mergePlacesById(previous, places));
    void writeJsonCache(cacheKey, { timestamp: Date.now(), places });
  }, []);

  const fetchGlobalOsmParking = useCallback(async (dataset: "garage" | "free") => {
    if (!navigator.onLine) return 0;
    if (loadedGlobalOsmRef.current.has(dataset)) return 0;
    const cacheKey = `parksthlm-osm-${dataset}-stockholm-v3`;
    const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[] }>(cacheKey);
    if (cached && Array.isArray(cached.places) && Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) {
      setBackgroundParking((previous) => mergePlacesById(previous, cached.places));
      loadedGlobalOsmRef.current.add(dataset);
      return cached.places.length;
    }

    const query = dataset === "garage"
      ? `[out:json][timeout:120];(nwr["amenity"="parking"]["parking"~"underground|multi-storey|garage"](${STOCKHOLM_DATA_BBOX});nwr["amenity"="parking"]["building"="parking"](${STOCKHOLM_DATA_BBOX});nwr["amenity"="parking_entrance"]["parking"~"underground|multi-storey|garage"](${STOCKHOLM_DATA_BBOX});nwr["amenity"="parking"]["fee"="yes"]["name"](${STOCKHOLM_DATA_BBOX});nwr["amenity"="parking"]["fee"="yes"]["operator"](${STOCKHOLM_DATA_BBOX}););out center tags;`
      : `[out:json][timeout:120];nwr["amenity"="parking"]["fee"="no"](${STOCKHOLM_DATA_BBOX});out center tags;`;
    const payload = await fetchOverpass(query);
    const sourceElements = payload && typeof payload === "object" && "elements" in payload
      ? (payload as { elements?: Array<Record<string, unknown>> }).elements ?? []
      : [];
    const publicPayload = dataset === "garage"
      ? {
          elements: sourceElements.filter((element) => {
            const tags = (element.tags ?? {}) as Record<string, string>;
            return ["yes", "customers", "permissive", "destination"].includes(tags.access) || ["yes", "no"].includes(tags.fee);
          }),
        }
      : payload;
    const places = parseOsmParking(publicPayload).filter((place) => dataset === "garage"
      ? place.kind === "garage" || isGarageName(place.name) || (place.kind === "surface" && place.name !== "Parkering" && !/markparkering/i.test(place.name) && place.priceText === "Avgift enligt OpenStreetMap")
      : place.free);
    setBackgroundParking((previous) => mergePlacesById(previous, places));
    loadedGlobalOsmRef.current.add(dataset);
    void writeJsonCache(cacheKey, { timestamp: Date.now(), places });
    return places.length;
  }, []);

  // Rensningen av gamla cachenycklar får bara köras en gång per besök.
  const staleCachePurgedRef = useRef(false);
  const fetchApiParking = useCallback(async (force = false) => {
    // En gång per session – annars öppnas IndexedDB i onödan vid varje hämtning.
    if (!staleCachePurgedRef.current) {
      staleCachePurgedRef.current = true;
      STALE_PARKING_CACHE_KEYS.forEach((key) => { void deleteJsonCache(key); });
    }
    const CACHE_KEY = "parksthlm-api-v6";
    if (!force) {
      const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[]; version?: number }>(CACHE_KEY);
      if (cached) {
        if (cached.version !== 6) {
          void deleteJsonCache(CACHE_KEY);
        } else {
          if (Array.isArray(cached.places)) setBackgroundParking((prev) => replaceSource(prev, "api", cached.places));
          if (Date.now() - cached.timestamp < 24 * 60 * 60 * 1000 || !navigator.onLine) return;
        }
      }
    }
    if (!navigator.onLine) return;
    try {
      const payload = await fetchJsonWithBundledFallback("/api/stockholm-parking", "stockholm-parking.json");
      const places = parseApiParking(payload);
      setBackgroundParking((prev) => replaceSource(prev, "api", places));
      void writeJsonCache(CACHE_KEY, { timestamp: Date.now(), version: 6, places });
      if (force) showNotice(places.length + " infartsparkeringar uppdaterades");
    } catch {
      if (force) showNotice("Infartsparkeringar kunde inte nås. Sparad data används.");
    }
  }, [showNotice]);

  const fetchBundledOsmParking = useCallback(async () => {
    for (const url of bundledDataUrls("osm-parking.json")) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const payload: unknown = await res.json();
        const places = parseOsmParking(payload);
        if (places.length > 0) {
          setBackgroundParking((previous) => mergePlacesById(previous, places));
          return;
        }
      } catch (error) {
        console.warn("[ParkiSthlm:OSM] Kunde inte läsa förpaketerad osm-parking.json:", url, error);
      }
    }
  }, []);

  const fetchOfficialRuleParking = useCallback(async (rules: OfficialRule[], scope: AreaScope) => {
    if (!navigator.onLine) return;
    const radiusMeters = Math.round(scope.radiusKm * 1000);
    const scopeKey = `${scope.center[0].toFixed(3)}-${scope.center[1].toFixed(3)}-${radiusMeters}`;
    const results = await Promise.all(rules.map(async (rule): Promise<ParkingPlace[]> => {
      const cacheKey = `parksthlm-stockholm-open-data-${rule}-${scopeKey}`;
      const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[]; version?: number }>(cacheKey);
      // Versionen höjs när tolkningen av föreskrifterna ändras, så att gamla cachade poster rensas.
      if (cached?.version === OFFICIAL_DATA_CACHE_VERSION && Array.isArray(cached.places) && Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) {
        return cached.places;
      }
      try {
        const params = new URLSearchParams({
          lat: String(scope.center[0]),
          lng: String(scope.center[1]),
          radius: String(radiusMeters),
        });
        const payload = await fetchJsonWithBundledFallback(
          `/api/stockholm-open-data/${rule}?${params}`,
          `${rule}.json`,
        );
        const places = parseOfficialRuleParking(payload, rule).filter((place) => isWithinArea(place, scope));
        void writeJsonCache(cacheKey, { timestamp: Date.now(), version: OFFICIAL_DATA_CACHE_VERSION, places });
        return places;
      } catch {
        return [];
      }
    }));
    setBackgroundParking((previous) => mergePlacesById(previous, results.flat()));
  }, []);

  const fetchAllOfficialRuleParking = useCallback(async (rules: OfficialRule[]) => {
    const missingRules = rules.filter((rule) => !loadedGlobalRulesRef.current.has(rule));
    if (missingRules.length === 0) return rules.reduce((sum, rule) => sum + (globalRuleCountsRef.current.get(rule) ?? 0), 0);
    const results = await Promise.all(missingRules.map(async (rule) => {
      const cacheKey = `parksthlm-stockholm-open-data-${rule}-all-v${OFFICIAL_DATA_CACHE_VERSION}`;
      const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[] }>(cacheKey);
      if (cached && Array.isArray(cached.places) && Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) {
        loadedGlobalRulesRef.current.add(rule);
        globalRuleCountsRef.current.set(rule, cached.places.length);
        return cached.places;
      }

      const payload = await fetchJsonWithBundledFallback(
        `/api/stockholm-open-data/${rule}?all=true`,
        `${rule}.json`,
      );
      const places = parseOfficialRuleParking(payload, rule);
      loadedGlobalRulesRef.current.add(rule);
      globalRuleCountsRef.current.set(rule, places.length);
      void writeJsonCache(cacheKey, { timestamp: Date.now(), places });
      return places;
    }));
    const places = results.flat();
    setBackgroundParking((previous) => replaceOfficialRules(previous, missingRules, places));
    return rules.reduce((sum, rule) => sum + (globalRuleCountsRef.current.get(rule) ?? 0), 0);
  }, []);

  const fetchEvCharging = useCallback(async () => {
    if (!navigator.onLine) return;
    const key = "parksthlm-ev-v4";
    const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[]; version?: number }>(key);
    if (cached?.version === 2 && Array.isArray(cached.places)) {
      setBackgroundParking((prev) => replaceSource(prev, "osm-ev", cached.places));
      if (Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) return;
    }
    try {
      const q = `[out:json][timeout:120];nwr["amenity"="charging_station"](${STOCKHOLM_DATA_BBOX});out center tags;`;
      const payload = await fetchOverpass(q);
      const places = parseOsmParking(payload)
        .filter((place) => (place.evSpaces ?? 0) > 0)
        .map((place): ParkingPlace => ({ ...place, source: "osm-ev" }));
      void writeJsonCache(key, { timestamp: Date.now(), version: 2, places });
      setBackgroundParking((prev) => replaceSource(prev, "osm-ev", places));
    } catch { /* silent */ }
  }, []);

  const fetchOcmCharging = useCallback(async () => {
    if (!navigator.onLine) return;
    const key = "parksthlm-ocm-v3";
    const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[]; version?: number }>(key);
    let ocmPlaces: ParkingPlace[] | null = null;
    if (cached?.version === 3 && Array.isArray(cached.places)) {
      ocmPlaces = cached.places;
      setBackgroundParking((prev) => {
        const injected = prev.map((p) => {
          if ((p.evSpaces ?? 0) === 0 || (p.evConnections ?? []).length > 0) return p;
          const match = ocmPlaces!.find((o) => (o.evConnections ?? []).length > 0 && distanceKm([p.lat, p.lng], [o.lat, o.lng]) < 0.05);
          return match ? { ...p, evConnections: match.evConnections } : p;
        });
        const ocmIds = new Set(prev.map((p) => p.id));
        return [...injected, ...ocmPlaces!.filter((o) => !ocmIds.has(o.id))];
      });
      if (Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) return;
    }
    try {
      const payload = await fetchJsonWithBundledFallback("/api/open-charge-map", "open-charge-map.json");
      ocmPlaces = parseOcmParking(payload);
      setBackgroundParking((prev) => {
        const injected = prev.map((p) => {
          if ((p.evSpaces ?? 0) === 0 || (p.evConnections ?? []).length > 0) return p;
          const match = ocmPlaces!.find((o) => (o.evConnections ?? []).length > 0 && distanceKm([p.lat, p.lng], [o.lat, o.lng]) < 0.05);
          return match ? { ...p, evConnections: match.evConnections } : p;
        });
        const ocmIds = new Set(prev.map((p) => p.id));
        return [...injected, ...ocmPlaces!.filter((o) => !ocmIds.has(o.id))];
      });
      void writeJsonCache(key, { timestamp: Date.now(), version: 3, places: ocmPlaces });
    } catch { /* silent */ }
  }, []);

  const fetchNobilCharging = useCallback(async () => {
    if (!navigator.onLine) return;
    const key = "parksthlm-nobil-v3";
    const cached = await readJsonCache<{ timestamp: number; places: ParkingPlace[]; version?: number }>(key);
    if (cached?.version === 2 && Array.isArray(cached.places)) {
      setBackgroundParking((prev) => replaceSource(prev, "nobil", cached.places));
      if (Date.now() - cached.timestamp < 60 * 60 * 1000) return;
    }

    try {
      const payload = await fetchJsonWithBundledFallback("/api/nobil", "nobil.json", { method: "POST" });
      const places = parseNobilParking(payload);
      setBackgroundParking((prev) => replaceSource(prev, "nobil", places));
      void writeJsonCache(key, { timestamp: Date.now(), version: 2, places });
    } catch {
      // Cached NOBIL data is retained if the provider cannot be reached.
    }
  }, []);

  // All data hämtas en gång i början och räknaren väntar in hela mängden.
  // Då är header-antal, listantal, kartans urval och antalet efter Alla-återställning
  // samma mängd i varje läge – inga senare bakgrundshämtningar ändrar siffran.
  // Kritiska steg körs i serie med engångsretry: importerat utbud och
  // Stockholmsstad-reglerna måste vara på plats när "Hämtar" försvinner.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await Promise.allSettled([fetchApiParking(), fetchBundledOsmParking()]);
        const ruleList: OfficialRule[] = ["ptillaten", "prorelsehindrad", "pmotorcykel"];
        let loadedRules = 0;
        for (let attempt = 0; attempt < 3 && loadedRules < ruleList.length; attempt++) {
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 700));
          loadedRules = await fetchAllOfficialRuleParking(ruleList);
        }
        // Laddarkerasfasen körs en gång till om något hämtningsteg fallerar
        // (anbindningsfel) – annars kan en senare filterklick fylla på mängden
        // och kortotalen skilja sig mellan Alla och Alla-återställning.
        const chargerPhase = () =>
          Promise.allSettled([
            fetchGlobalOsmParking("garage"),
            fetchGlobalOsmParking("free"),
            fetchEvCharging(),
            fetchOcmCharging(),
            fetchNobilCharging(),
          ]);
        let chargerResults = await chargerPhase();
        if (chargerResults.some((result) => result.status === "rejected")) {
          await new Promise((resolve) => setTimeout(resolve, 700));
          chargerResults = await chargerPhase();
        }
      } finally {
        if (alive) {
          setBootLoading(false);
          // Startköret är klart: mängden fryses så att inget bakgrundsanrop kan
          // ändra antalet mitt under passet.
          datasetFrozenRef.current = true;
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [fetchAllOfficialRuleParking, fetchApiParking, fetchBundledOsmParking, fetchEvCharging, fetchGlobalOsmParking, fetchNobilCharging, fetchOcmCharging]);

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      setWarmLoading(true);
      void fetchApiParking().finally(() => setWarmLoading(false));
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [fetchApiParking]);

  useEffect(() => {
    const isStandaloneMode = window.matchMedia("(display-mode: standalone)").matches ||
                          (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    // Den inbyggda appen är redan installerad – den ska aldrig be om att bli tillagd på
    // hemmaskärmen, och dess yta räknas som standalone.
    const nativeApp = isNativeApp();
    setIsStandalone(isStandaloneMode || nativeApp);

    const shouldOfferInstall = !nativeApp && isMobileDevice() && !isStandaloneMode && !hasRecentPwaInstallDismissal();
    const openInstallPrompt = () => {
      setCanInstall(true);
      setInstallPlatform(isIosDevice() ? "ios" : "android");
      setManualInstallHelp(false);
      setPwaInstallOpen(true);
    };
    let promptFallbackTimer: number | undefined;
    if (shouldOfferInstall) {
      openInstallPrompt();
    }

    // Check if inline script already captured the event before React mounted
    if ((window as any).__ipp) {
      deferredPromptRef.current = (window as any).__ipp as BeforeInstallPromptEvent;
      setCanInstall(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setCanInstall(true);
      setManualInstallHelp(false);
      if (shouldOfferInstall) openInstallPrompt();
    };

    const handleAppInstalled = () => {
      deferredPromptRef.current = null;
      setCanInstall(false);
      setIsStandalone(true);
      setPwaInstallOpen(false);
      showNotice("Appen installerad!");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    if (shouldOfferInstall) {
      promptFallbackTimer = window.setTimeout(() => {
        if (deferredPromptRef.current || isStandaloneMode || hasRecentPwaInstallDismissal()) return;
        openInstallPrompt();
      }, 1200);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      if (promptFallbackTimer) window.clearTimeout(promptFallbackTimer);
    };
  }, []);

  useEffect(() => {
    if (!pwaInstallOpen) return;

    const focusInstallAction = window.requestAnimationFrame(() => installActionRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissPwaInstall();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusInstallAction);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [pwaInstallOpen]);

  useEffect(() => {
    if (!mapNodeRef.current || mapRef.current) return;
    let cancelled = false;

    // MapLibre kräver WebGL2 och kastar utan det – ett sådant fel tar med hela
    // appen (blank sida). Utan GPU-stöd ritas ingen karta, men listan,
    // kalkylatorn och priserna fungerar som vanligt.
    if (!mapCanvasSupported()) {
      setMapUnsupported(true);
      return;
    }

    const map = new MapLibreMap({
      container: mapNodeRef.current,
      style: OSM_RASTER_STYLE,
      center: toLngLat(STOCKHOLM_CENTER),
      zoom: 13,
      minZoom: 10,
      maxZoom: 19,
      maxPitch: 60,
      pitch: 0,
      bearing: 0,
      attributionControl: { compact: true },
      fadeDuration: 0,
      // På webben undefined (service workern sköter offline-kartan), i den inbyggda appen
      // en krok som läser sparade kartrutor från telefonens IndexedDB.
      transformRequest: nativeTileRequestTransform(),
    });
    mapRef.current = map;
    applyMap3dInteractions(map, map3dRef.current);

    map.on("load", () => {
      if (cancelled) return;
      // Basvägar som syns även offline under de cachade kartrutorna.
      const baseFeatures: GeoFeature[] = OFFLINE_BASE_ROADS.map((positions) => ({
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: positions.map(toLngLat) },
      }));
      map.addSource("offline-base", { type: "geojson", data: { type: "FeatureCollection", features: baseFeatures } });
      map.addLayer({ id: "offline-base-wide", type: "line", source: "offline-base", paint: { "line-color": "#c7d0d1", "line-width": 5, "line-opacity": 0.55 } });
      map.addLayer({ id: "offline-base-inner", type: "line", source: "offline-base", paint: { "line-color": "#f8faf9", "line-width": 2, "line-opacity": 0.95 } });

      // Taxeområdena ritas som rena bakgrundslager. Polygontäcken ligger ovanpå nästan hela
      // innerstaden, så om de fångade klick gick det inte att sätta den röda kartmarkören där.
      // Reglerna för ett område nås i stället via taxemärket i kortet för vald kartposition.
      const taxFeatures: GeoFeature[] = [...TAX_AREAS].sort((a, b) => b.tariff - a.tariff).map((area) => ({
        type: "Feature",
        properties: { color: TARIFFS[area.tariff].color },
        geometry: {
          type: "Polygon",
          coordinates: [[...area.positions.map(toLngLat), toLngLat(area.positions[0])]],
        },
      }));
      map.addSource("tax-areas", { type: "geojson", data: { type: "FeatureCollection", features: taxFeatures } });
      map.addLayer({ id: "tax-fill", type: "fill", source: "tax-areas", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.24 } });
      map.addLayer({ id: "tax-line", type: "line", source: "tax-areas", paint: { "line-color": ["get", "color"], "line-width": 1.8, "line-opacity": 0.88 } });

      // Föreskriftslinjer (gatusträckor) – datan fylls på av effekten nedan.
      map.addSource("street-rules", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "street-casing", type: "line", source: "street-rules", paint: { "line-color": "#ffffff", "line-width": ["case", [">", ["get", "wide"], 0], 8, 7], "line-opacity": 0.9 } });
      map.addLayer({ id: "street-main", type: "line", source: "street-rules", paint: { "line-color": ["get", "color"], "line-width": ["case", [">", ["get", "wide"], 0], 4.8, 3.6], "line-opacity": 0.92 } });

      // GPS-noggrannhet som fylld cirkel runt positionen.
      map.addSource("accuracy", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "accuracy-fill", type: "fill", source: "accuracy", paint: { "fill-color": "#3478f6", "fill-opacity": 0.08 } });

      // Rutten ritas ovanpå allt annat kartinnehåll.
      map.addSource("route", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "route-casing", type: "line", source: "route", paint: { "line-color": "#ffffff", "line-width": 10, "line-opacity": 0.92 } });
      map.addLayer({ id: "route-line", type: "line", source: "route", paint: { "line-color": "#1266ee", "line-width": 6, "line-opacity": 1 } });

      mapReadyRef.current = true;
      setMapReady(true);
    });

    // Klick på en föreskriftslinje öppnar platsen – linjerna ligger över taxepolygonerna.
    map.on("click", "street-main", (event) => {
      const id = (event.features?.[0]?.properties as { id?: string } | undefined)?.id;
      const place = id ? streetPlaceByIdRef.current.get(id) : undefined;
      if (!place) return;
      setSelectedZone(null);
      setClickedPosition(null);
      setSelectedParking(place);
    });

    let reverseController: AbortController | null = null;
    map.on("click", (event) => {
      const pos: LatLng = toLatLng(event.lngLat);
      
      setSelectedZone(null);
      setSelectedParking(null);
      setClickedPosition(pos);
      setClickedAddress(null);
      setSearchFocused(false);
      
      if (window.navigator.onLine) {
        setClickedLoading(true);
        // Ett nytt klick avbryter det förra anropet så att ett gammalt svar inte skriver över.
        reverseController?.abort();
        const controller = new AbortController();
        reverseController = controller;
        fetch(`https://nominatim.openstreetmap.org/reverse?lat=${pos[0]}&lon=${pos[1]}&format=jsonv2&zoom=18&accept-language=${getLang()}`, { signal: controller.signal })
          .then((res) => {
            if (!res.ok) throw new Error("reverse-geocoding-failed");
            return res.json();
          })
          .then((data) => {
            if (controller.signal.aborted) return;
            const address = data.address;
            const road = address.road || address.pedestrian || address.suburb || address.village || data.display_name.split(",")[0];
            setClickedAddress(road || "Klickad position");
          })
          .catch((error) => {
            if (error?.name === "AbortError") return;
            setClickedAddress("Klickad position");
          })
          .finally(() => {
            if (reverseController === controller) setClickedLoading(false);
          });
      } else {
        setClickedAddress("Klickad position (offline)");
      }
    });

    map.on("moveend", () => {
      // Avståndsreferensen flyttas endast när användaren själv panerar kartan.
      // Programmatiska flyttar (kortklick, sök) får inte smyglägga listans avstånd.
      if (userPanRef.current) {
        userPanRef.current = false;
        setViewCenter(toLatLng(map.getCenter()));
      }
      setMapZoom(map.getZoom());
    });

    // Mobil: när man drar/panorerar kartan fälls sökpanelen upp så att kartan blir större.
    // Programmatiska kameraändringar (flyTo/easeTo) saknar originalEvent och rör inte panelen.
    map.on("movestart", (event) => {
      if (!event.originalEvent) return;
      userPanRef.current = true;
      if (!window.matchMedia("(max-width: 860px)").matches) return;
      setPanelCollapsed(true);
    });

    // Körlägets zoom ("höjden") ska ligga kvar tills användaren ändrar den själv –
    // spara den så att nästa körning startar på samma höjd.
    map.on("zoomend", () => {
      if (routeInfoRef.current?.tracking) {
        const zoom = map.getZoom();
        drivingZoomRef.current = zoom;
        try {
          localStorage.setItem(DRIVING_ZOOM_KEY, String(zoom));
        } catch {
          /* lagring saknas – kör vidare utan att spara */
        }
      }
    });

    window.setTimeout(() => map.resize(), 100);
    return () => {
      cancelled = true;
      map.remove();
      mapRef.current = null;
      mapReadyRef.current = false;
      removeAllMarkers(parkingMarkersRef.current);
      clickMarkerRef.current?.remove();
      clickMarkerRef.current = null;
      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      parkedCarMarkerRef.current?.remove();
      parkedCarMarkerRef.current = null;
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      setMapReady(false);
    };
  }, []);

  // 2D/3D-läge: slå på/av rotation och lutning med gester. Stängs 3D av rätas
  // kartan upp direkt – nästa GPS-uppdatering i körläge håller den sedan platt.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map3dRef.current = map3dEnabled;
    applyMap3dInteractions(map, map3dEnabled);
    if (!map3dEnabled) map.easeTo({ pitch: 0, bearing: 0, duration: 300 });
  }, [map3dEnabled, mapReady]);

  const setMap3d = (enabled: boolean) => {
    setMap3dEnabled(enabled);
    writeMap3dEnabled(enabled);
    showNotice(enabled ? "3D-karta på – luta och vrid med två fingrar" : "2D-karta på – platt karta norr-upp");
  };

  // Hantera klickad markör på kartan reaktivt
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    clickMarkerRef.current?.remove();
    clickMarkerRef.current = null;
    if (clickedPosition) {
      const element = makeMarkerElement("click-marker-wrap", '<div class="click-marker"></div>');
      clickMarkerRef.current = new MapLibreMarker({ element, anchor: "bottom" })
        .setLngLat(toLngLat(clickedPosition))
        .addTo(map);
    }
  }, [clickedPosition, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    searchMarkerRef.current?.remove();
    searchMarkerRef.current = null;
    if (!searchPosition) return;
    const element = makeMarkerElement("search-marker-wrap", '<div class="search-marker" aria-label="Sökt adress"></div>');
    searchMarkerRef.current = new MapLibreMarker({ element, anchor: "bottom" })
      .setLngLat(toLngLat(searchPosition))
      .addTo(map);
  }, [searchPosition, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    parkedCarMarkerRef.current?.remove();
    parkedCarMarkerRef.current = null;
    if (!parkedCar) return;
    // Avståndet står på markören bara när vi vet var användaren är – annars vore det en gissning.
    const distanceLabel = userPosition
      ? formatDistance(distanceKm(userPosition, [parkedCar.lat, parkedCar.lng]))
      : undefined;
    const { className, html } = parkedCarIcon(distanceLabel);
    const element = makeMarkerElement(className, html);
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      setParkedCarOpen(true);
    });
    // Nålen längst ner på markören (se .parked-car-marker) ska peka på bilen.
    parkedCarMarkerRef.current = new MapLibreMarker({ element, anchor: "bottom", offset: [0, 6] })
      .setLngLat(toLngLat([parkedCar.lat, parkedCar.lng]))
      .addTo(map);
  }, [parkedCar, userPosition, mapReady]);

  // Härledda filter – används i UI, hämtning och listlogik.
  const garageActive = activeFilters.includes("garage");
  const streetActive = activeFilters.includes("street");
  const freeActive = activeFilters.includes("free");
  const disabledActive = activeFilters.includes("disabled");
  const evActive = activeFilters.includes("ev");
  const mcActive = activeFilters.includes("mc");
  const residentActive = activeFilters.includes("resident");
  const hasTariffFilter = activeFilters.some((filter) => typeof filter === "number");
  // Etikett för rubriker och toast: "Garage + Elbil" eller "Alla parkeringar".
  const filterLabel = activeFilters.length === 0
    ? categoryLabel("all")
    : activeFilters.map((filter) => categoryLabel(filter)).join(" + ");

  // Varje aktivt filter måste uppfyllas samtidigt (AND) – Garage+Elbil visar bara
  // garage med laddplats, Gata+Elbil bara gatu-/markparkering med laddplats osv.
  const matchesCategory = useCallback((place: ParkingPlace) => {
    // Garage och gata är platstyper: de kombineras med ELLER (se matchesPlaceTypeFilters).
    const isGarageInList = (candidate: ParkingPlace) => {
      if (candidate.kind === "garage") return true;
      return candidate.kind !== "charger" && isGarageName(candidate.name);
    };
    const isStreetInList = (candidate: ParkingPlace) => {
      // "Gata" betyder gatuparkering. Ett P-hus, en laddstationsyta eller en
      // köp- och parkeringsyta vid en anläggning är inte gatuparkering – även
      // om källan klassat den som en öppen yta. Undantaget är gatans egna
      // laddplatser ("Laddgata …"), som är gatuparkering med laddning.
      const onStreetCharge = isOnStreetCharging(candidate);
      if (candidate.kind !== "street" && !onStreetCharge) return false;
      return !(isGarageName(candidate.name) || (isChargingFacility(candidate) && !onStreetCharge));
    };
    if (!matchesPlaceTypeFilters(place, activeFilters, { isGarage: isGarageInList, isStreet: isStreetInList })) return false;
    for (const filter of activeFilters) {
      if (filter === "free") {
        if (!place.free) return false;
        continue;
      }
      // Platstypen är redan kontrollerad ovan.
      if (filter === "garage" || filter === "street") continue;
      if (filter === "disabled") {
        if ((place.disabledSpaces ?? 0) <= 0) return false;
        continue;
      }
      if (filter === "ev") {
        if ((place.evSpaces ?? 0) <= 0) return false;
        if (evMinPower > 0) {
          const connections = place.evConnections ?? [];
          if (connections.length === 0 || evMaxPower(place) < evMinPower) return false;
        }
        if (evConnector !== "all") {
          const connections = place.evConnections ?? [];
          if (connections.length === 0) return false;
          if (!connections.some((connection) => evConnectionGroups(connection.type).includes(evConnector))) return false;
        }
        continue;
      }
      if (filter === "mc") {
        if ((place.mcSpaces ?? 0) <= 0) return false;
        continue;
      }
      if (filter === "resident") {
        if (!isResidentPermitPlace(place)) return false;
        continue;
      }
      if (place.tariff !== filter) return false;
    }
    return true;
  }, [activeFilters, evConnector, evMinPower]);

  // Samma regler som men med ett enda filter – används för att förhandsberäkna
  // bästa träffen i sammansatta sökningar ("Gratis Sveavägen") utan att gissa.
  const matchesSingleFilter = (place: ParkingPlace, filter: Category): boolean => {
    if (filter === "free") return !!place.free;
    if (filter === "garage") {
      // Samma typrenhet som i listan: garage är garage, inte en laddstations-nod
      // och inte en öppen yta som råkar heta något. Gatans laddplats ("Laddgata …")
      // är aldrig ett garage, inte ens när en annan källa råkat kopiera ett
      // garagekoordinat till kortet.
      if (isOnStreetCharging(place)) return false;
      return place.kind === "garage" || (place.kind !== "charger" && isGarageName(place.name));
    }
    if (filter === "street") return isStreetParkingPlace(place) || isOnStreetCharging(place);
    if (filter === "disabled") return (place.disabledSpaces ?? 0) > 0;
    if (filter === "ev") {
      if ((place.evSpaces ?? 0) <= 0) return false;
      if (evMinPower > 0 && (place.evConnections ?? []).length > 0 && evMaxPower(place) < evMinPower) return false;
      if (evConnector !== "all") {
        const connections = place.evConnections ?? [];
        if (connections.length === 0 || !connections.some((connection) => evConnectionGroups(connection.type).includes(evConnector))) return false;
      }
      return true;
    }
    if (filter === "mc") return (place.mcSpaces ?? 0) > 0;
    if (filter === "resident") return isResidentPermitPlace(place);
    return place.tariff === filter;
  };
  // Alla aktiva filter: platstyperna (garage/gata) är alternativ, övriga är villkor.
  const matchesActiveFilters = (place: ParkingPlace, filters: Category[]): boolean => matchesPlaceTypeFilters(place, filters, {
    isGarage: (candidate) => matchesSingleFilter(candidate, "garage"),
    isStreet: (candidate) => matchesSingleFilter(candidate, "street"),
  }) && filters.every((filter) => filter === "garage" || filter === "street" || matchesSingleFilter(place, filter));

  // Brytpunkt för avstånd: egen position, sedan sökningen. Ett valt adressförslag
  // sätter området det flyger till – är sökpositionen bortnollställd av en senare
  // datahämtning får korten inte mäta från en gammal kartmitt medan användaren
  // står vid platsen ("8,7 km från kartan" intill markören i bild).
  const focusPosition = userPosition || searchPosition || (limitToArea ? areaScope?.center : null) || viewCenter;
  const hasOfficialStreetData = allParking.some((place) => place.id.startsWith("stockholm-open-data-ptillaten-"));
  // Adressberikningen görs i en memo i stället för i en effekt som skriver tillbaka till
  // samma state – annars renderas hela trädet två gånger per datamängdsändring.
  const displayParking = useMemo(() => markConflictingStreetRates(applyStreetTariffFallback(addNearbyStreetAddresses(cleanParkingPlaces(applyPublicFacilitySources(canonicaliseStreetSpellings(allParking)))))), [allParking]);
  const serviceTonightByPlace = useMemo(() => {
    if (!serviceTonightOnly) return null;
    const now = wallNow;
    const occurrences = new Map<string, ServiceOccurrence>();
    displayParking.forEach((place) => {
      if (!place.serviceText) return;
      const occurrence = nextServiceOccurrence(place.serviceText, now, SERVICE_TONIGHT_HOURS);
      if (occurrence) occurrences.set(place.id, occurrence);
    });
    return occurrences;
  }, [displayParking, serviceTonightOnly, wallNow]);
  const residentDistricts = useMemo(() => {
    const districts = new Set<string>();
    displayParking.forEach((place) => {
      if (isResidentPermitPlace(place)) districts.add(officialDistrictOf(place));
    });
    return [...districts].sort((first, second) => first.localeCompare(second, "sv"));
  }, [displayParking]);
  const parkingAreas = useMemo(() => {
    // En plats per område – versalvarianter ("MÄRSTA"/"Märsta") räknas som samma
    // och den skrivningen som har gemener föredras.
    const byKey = new Map<string, string>();
    displayParking.forEach((place) => {
      const area = canonicalAreaLabel(place.area);
      if (!area || /^(stockholm|okänd|unknown)$/i.test(area)) return;
      const key = normalize(area);
      const existing = byKey.get(key);
      if (existing == null || (isAllCapsText(existing) && !isAllCapsText(area))) byKey.set(key, area);
    });
    return [...byKey.values()].sort((first, second) => first.localeCompare(second, "sv"));
  }, [displayParking]);
  // ETT dataset per session: dubblettsammanslagningen körs en enda gång över hela
  // mängden (inte per filter, som tidigare gjorde Gata-storleken skild från Alla).
  // Alla, Gata, Garage, Gratis, karta, Visa fler och återställning hämtar sedan från
  // samma lista – ett delfilter kan aldrig bli större än Alla och talen kan inte
  // glida mellan klick. Nya källposter lands bara bakom "Hämtar"-signalen.
  const officialLocalStreetNames = useMemo(() => {
    const names = new Set<string>();
    displayParking.forEach((place) => {
      if (place.source === "stockholm-open-data" && place.kind === "street") names.add(streetNameOfAddress(place.address));
    });
    return names;
  }, [displayParking]);
  const canonicalParking = useMemo(
    () => collapseIdenticalEntries(dedupeDisplayParking(displayParking, "all"))
      .map((place) => {
        const area = canonicalAreaLabel(place.area);
        return area === place.area ? place : { ...place, area };
      }),
    [displayParking],
  );
  const filteredBeforeQuery = useMemo(
    () => canonicalParking.filter((place) =>
      // Lokala gatukort tas bara bort där staden har egna föreskrifter på samma
      // gata – andra orter (Märsta, Arlanda) behåller sin parkering.
      !(hasOfficialStreetData && place.source === "local" && place.kind === "street" && officialLocalStreetNames.has(streetNameOfAddress(place.address)))
      && (!limitToArea || !areaScope || isWithinArea(place, areaScope))
      && matchesParkingFilters(place, { matchesCategory, selectedArea })
      && (!residentActive || residentDistrict === "all" || officialDistrictOf(place) === residentDistrict)
      && (!serviceTonightOnly || serviceTonightByPlace?.has(place.id)),
    ),
    [areaScope, canonicalParking, hasOfficialStreetData, limitToArea, matchesCategory, officialLocalStreetNames, residentActive, residentDistrict, selectedArea, serviceTonightByPlace, serviceTonightOnly],
  );

  // Varje ord måste träffa en plats – ett enda ord som inte finns i någon
  // förteckning ("RB Ymer") tystar hela sökningen.
  // Texten som styr rubrik, lista, sortering och avståndsankare – en och samma.
  // Fältet kan innehålla platsdelen medan queryFilter är tom (eftersom ett
  // förslag valdes eller ett filterord fångades upp), och då får listan inte
  // tyst falla tillbaka till hela filtret: "Vasastaden" + Garage måste fortfarande
  // visa garagen nära Vasastaden, i båda ordningarna. Ett ord som redan valts som
  // chip ("garage", "gratis", "taxa 2") är ett filter, inte en plats.
  const searchText = useMemo(() => {
    const chosen = queryFilter.trim();
    if (chosen) return chosen;
    const field = query.trim();
    if (!field || parseSearchQuery(field).filter) return "";
    return field;
  }, [query, queryFilter]);
  // Ord som saknas i datan får inte låtsas vara en träff, men de ska heller inte
  // dölja de platser som finns: prova utan det minst speciella ordet och säg i
  // listan vad som matchade.
  const searchPlan = useMemo(
    () => buildSearchPlan(filteredBeforeQuery, searchText),
    [filteredBeforeQuery, searchText],
  );

  const filteredParking = useMemo(
    () => filteredBeforeQuery.filter((place) => matchesSearchText(place, searchPlan.phrase)),
    [filteredBeforeQuery, searchPlan.phrase],
  );
  const feeCalculation = useMemo(() => {
    const start = new Date(calcStartInput);
    const end = new Date(calcEndInput);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
      return { calculation: null as TariffFeeCalculation | null, error: "Välj både start- och sluttid." };
    }
    if (end.getTime() <= start.getTime()) {
      return { calculation: null as TariffFeeCalculation | null, error: "Sluttiden måste vara efter starttiden." };
    }
    return { calculation: calculateTariffFee(calcTariff, start, end), error: null as string | null };
  }, [calcEndInput, calcStartInput, calcTariff]);
  const parkedCarServiceWarning = useMemo(() => {
    if (!parkedCar) return null;
    return findServiceWarningNear(displayParking, parkedCar.lat, parkedCar.lng, wallNow, SERVICE_WARNING_HOURS);
  }, [displayParking, parkedCar, wallNow]);

  useEffect(() => {
    if (!parkedCar?.reminder || !parkedCarServiceWarning) return;
    const leadMs = reminderLeadOf(parkedCar) * 60 * 1000;
    const msLeft = parkedCarServiceWarning.occurrence.start.getTime() - wallNow.getTime();
    if (msLeft < 0 || msLeft > leadMs) return;
    if (serviceReminderFiredRef.current === parkedCarServiceWarning.occurrence.start.getTime()) return;
    serviceReminderFiredRef.current = parkedCarServiceWarning.occurrence.start.getTime();
    notifyParkedCar(
      `Servicetid ${formatServiceOccurrence(parkedCarServiceWarning.occurrence, wallNow)}: ${parkedCarServiceWarning.place.address}. Flytta bilen i tid.`,
      "parksthlm-service-warning",
    );
  }, [notifyParkedCar, parkedCar, parkedCarServiceWarning, wallNow]);
  const selectedParkingTariff = selectedParking && isTariffId(selectedParking.tariff) ? selectedParking.tariff : null;
  const selectedParkingCopy = selectedParking ? placeListCopy(selectedParking) : null;
  // Föreskrivna taxor utanför appens taxa 1–5 (taxa 11–14 m.m.) beskrivs med en hel
  // mening i källan. Beloppet får plats i faktarutan, men hela skrivningen behöver en
  // egen rad – annars blir "Pris" en textvägg i en smal kolumn.
  // Ett garage har egen avgift. När källan bara lånat områdets gatutaxa måste
  // detaljen säga varför priset är okänt i stället för att hyra gatans taxa.
  const selectedGarageZoneNote = selectedParking && hasGarageZonePriceOnly(selectedParking)
    ? isTariffId(selectedParking.tariff)
      ? `Taxa ${selectedParking.tariff} gäller för gatuparkeringen runtom – garaget har en egen avgift som källan inte uppger.`
      : "Taxan för området gäller gatuparkeringen runtom – garaget har en egen avgift som källan inte uppger."
    : null;
  // "Avgift enligt föreskrift" är bara sant när beloppet kommer från en
  // gatuföreskrift. Har anläggningen ett eget publicerat pris ska rutans etikett
  // säga det, annars står ett verifierat taxebelopp och kallas föreskrift.
  const selectedParkingOfficialRate = selectedParking && !selectedParking.free && !selectedParkingTariff
    && selectedParking.priceText.length > 40
    ? selectedParking.priceText
    : null;
  // Priset visas redan i en större ruta (taxelistan eller avgiftsrutan) – då visas inte samma pris i headern.
  const priceBoxBelow = selectedParking != null && ((selectedParking.rateList?.length ?? 0) > 0 || (selectedParkingOfficialRate != null && (selectedParking.rateList?.length ?? 0) === 0));
  const selectedRateLabel = selectedParking?.rateSource
    ? `Avgift enligt ${selectedParking.rateSource}`
    : "Avgift enligt föreskrift";
  // P-skivepanelen visas när man öppnat den, eller när en nedräkning redan räknar ner
  // på just den här platsen.
  const discPanelPinned = selectedParking != null && discTimer != null && discTimer.placeId === selectedParking.id;
  const discPanelOpen = discEnabled && (discOpen || discPanelPinned);
  const selectedNavigation = selectedParking ? navigationLinks(selectedParking.lat, selectedParking.lng) : null;
  const selectedResidentPermit = selectedParking ? residentPermitOf(selectedParking.priceText) : null;
  const selectedServiceOccurrence = selectedParking?.serviceText
    ? nextServiceOccurrence(selectedParking.serviceText, wallNow, 7 * 24)
    : null;
  const selectedEvOperator = selectedParking && (selectedParking.evSpaces ?? 0) > 0
    ? evOperatorForName(selectedParking.name)
    : null;

  // Hämtar bara de datakällor som den kombinerade filteruppsättningen kan behöva
  // (Garage+Elbil = OSM-garage + laddplatser, Gata+Elbil = laddplatser + gatuföreskrifter
  // behövs inte för gata+elbil... se unionslogiken nedan). Tom uppsättning = allt (Alla).
  // fetchGlobalOsmParking/fetchAllOfficialRuleParking har egna minnes-/IDB-granser,
  // så redan hämtade källor hämtas inte om igen.
  const loadForFilters = useCallback(async (filters: Category[]) => {
    if (!online) {
      showNotice("Områdessökning kräver internet. Sparad data kan fortfarande visas.");
      return;
    }

    const osmSets = new Set<"garage" | "free">();
    const rules = new Set<OfficialRule>();
    let wantEv = false;
    let wantApi = false;
    if (filters.length === 0) {
      osmSets.add("garage");
      osmSets.add("free");
      rules.add("ptillaten");
      rules.add("prorelsehindrad");
      rules.add("pmotorcykel");
      wantEv = true;
      wantApi = true;
    } else {
      for (const filter of filters) {
        if (filter === "garage") {
          osmSets.add("garage");
          wantApi = true;
        } else if (filter === "free") {
          osmSets.add("free");
          rules.add("ptillaten");
        } else if (filter === "street" || filter === "resident" || typeof filter === "number") {
          rules.add("ptillaten");
        } else if (filter === "disabled") {
          rules.add("prorelsehindrad");
        } else if (filter === "mc") {
          rules.add("pmotorcykel");
        } else if (filter === "ev") {
          wantEv = true;
        }
      }
      // Officiella gatuföreskrifter är alltid kind=street och saknar laddplatser –
      // vid Garage- eller Elbil-filter kan de aldrig uppfylla AND-villkoret och
      // hämtas därför inte (Garage+Elbil och Gata+Elbil blir billigare att hämta).
      if (garageActive || evActive) rules.clear();
    }

    setAreaLoading(true);
    try {
      const tasks: Promise<number>[] = [];
      for (const dataset of osmSets) tasks.push(fetchGlobalOsmParking(dataset));
      if (rules.size > 0) tasks.push(fetchAllOfficialRuleParking([...rules]));
      if (wantEv) tasks.push(Promise.all([fetchEvCharging(), fetchOcmCharging(), fetchNobilCharging()]).then(() => 0));
      // Ingen framgångs-toast med antal källposter – räkningen i listan är den
      // enda ärliga siffran och en gammal notis får inte stå kvar över listan.
      await Promise.all(tasks);
      if (wantApi) tasks.push(fetchApiParking().then(() => 0));
    } catch {
      const label = filters.length === 0 ? categoryLabel("all") : filters.map((filter) => categoryLabel(filter)).join(" + ");
      showNotice(`All data för ${label.toLowerCase()} kunde inte hämtas just nu. Sparad data visas.`);
    } finally {
      setAreaLoading(false);
    }
  }, [fetchAllOfficialRuleParking, fetchApiParking, fetchEvCharging, fetchGlobalOsmParking, fetchNobilCharging, fetchOcmCharging, online, showNotice, streetActive, garageActive]);

  const loadCurrentMapView = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return;
    const center = toLatLng(map.getCenter());
    const mapBounds = map.getBounds();
    const bounds = {
      north: mapBounds.getNorth(),
      south: mapBounds.getSouth(),
      east: mapBounds.getEast(),
      west: mapBounds.getWest(),
    };
    // Kartvyn kan vara större än vad datakällorna klarar. Vi hämtar då den största
    // tillåtna radien i stället för att neka – knappen ska alltid göra något.
    const visibleRadiusKm = distanceKm(center, [bounds.north, bounds.east]);
    const clampedToMaxRadius = visibleRadiusKm > MAX_AREA_RADIUS_KM;
    const scope: AreaScope = {
      center,
      label: clampedToMaxRadius ? `kartans mitt (max ${MAX_AREA_RADIUS_KM} km)` : "aktuell kartvy",
      radiusKm: Math.min(MAX_AREA_RADIUS_KM, Math.max(AREA_SEARCH_RADIUS_KM, visibleRadiusKm)),
    };
    setAreaScope(scope);
    setLimitToArea(true);
    setAreaLoading(true);
    // Uttrycklig användarhandling: släpp in ny data och fryser igen när hämtningen
    // är klar. Då blir antalet stabilt mellan klick men följer med när man ber om det.
    datasetFrozenRef.current = false;
    // Unionen av de föreskrifter som den aktiva filterkombinationen kan behöva.
    const rules = new Set<OfficialRule>();
    if (activeFilters.length === 0) {
      rules.add("ptillaten");
    } else {
      for (const filter of activeFilters) {
        if (filter === "street" || filter === "free" || filter === "resident" || typeof filter === "number") rules.add("ptillaten");
        if (filter === "disabled") rules.add("prorelsehindrad");
        if (filter === "mc") rules.add("pmotorcykel");
      }
      // Officiella poster är kind=street och saknar laddplatser – vid Garage/Elbil
      // kan de aldrig matcha AND-villkoret.
      if (garageActive || evActive) rules.clear();
    }
    const officialRules: OfficialRule[] = [...rules];
    const tasks: Promise<unknown>[] = [fetchNearbyOsmParking(scope)];
    if (officialRules.length > 0) tasks.push(fetchOfficialRuleParking(officialRules, scope));
    if (evActive) tasks.push(Promise.allSettled([fetchEvCharging(), fetchOcmCharging(), fetchNobilCharging()]));
    try {
      const results = await Promise.allSettled(tasks);
      const anySucceeded = results.some((result) => result.status === "fulfilled");
      if (anySucceeded) {
        showNotice(clampedToMaxRadius
          ? `Kartvyn täcker mer än ${MAX_AREA_RADIUS_KM} km. Visar ${filterLabel.toLowerCase()} inom ${Math.round(scope.radiusKm)} km från mitten – zooma in för fler platser.`
          : `Visar ${filterLabel.toLowerCase()} i aktuell kartvy`);
      } else {
        showNotice("All parkeringsdata i kartvyn kunde inte hämtas. Sparad data visas.");
      }
    } finally {
      setAreaLoading(false);
      datasetFrozenRef.current = true;
    }
  }, [activeFilters, evActive, fetchEvCharging, fetchNearbyOsmParking, fetchNobilCharging, fetchOcmCharging, fetchOfficialRuleParking, filterLabel, garageActive, showNotice]);


  useEffect(() => {
    if (!mcActive) {
      lastMcFitCountRef.current = 0;
      return;
    }

    const map = mapRef.current;
    const motorcyclePlaces = filteredParking.filter((place) => (place.mcSpaces ?? 0) > 0);
    if (!map || motorcyclePlaces.length < 2 || motorcyclePlaces.length <= lastMcFitCountRef.current) return;

    lastMcFitCountRef.current = motorcyclePlaces.length;
    map.fitBounds(boundsOf(motorcyclePlaces.map((place) => [place.lat, place.lng] as LatLng)), {
      padding: 52,
      maxZoom: 11,
    });
  }, [filteredParking, mcActive]);

  const searchMatches = useMemo(() => {
    const places = filteredParking.filter((place) => matchesSearchText(place, searchPlan.phrase));
    return places
      .map((place) => ({
        place,
        distance: distanceKm(focusPosition, [place.lat, place.lng] as LatLng),
        relevance: searchRelevance(place, searchPlan.phrase),
      }))
      // Närmast först, textträffen som skiljeline – listan ska börja vid
      // platsen man står vid, inte vid en liknande namnträff tvärs över stan.
      .sort((first, second) => first.distance - second.distance || first.relevance - second.relevance)
      .map(({ place, distance }) => ({ place, distance }));
  }, [filteredParking, focusPosition, searchPlan.phrase]);

  // Kortens avstånd slås upp i samma ordning i detaljen – klick kan inte längre
  // ändra siffran, eftersom detaljen läser värdet kortet redan visade.
  const distanceById = useMemo(
    () => new Map(searchMatches.map((match) => [match.place.id, match.distance])),
    [searchMatches],
  );
  const distanceRefLabel = userPosition
    ? "från din position"
    : searchPosition || (limitToArea && areaScope)
      ? distanceFromHit ? "från närmaste träffen" : "från sökplatsen"
      : "från kartans mitt";
  // Samma referens som korten visar – på den korta form som får plats i raden.
  // Kortet ska säga vad avståndet gäller i hele orden – "från sök" är en halv
  // text som får läsaren att gissa vad som saknas.
  const distanceRefShort = userPosition
    ? "från dig"
    : searchPosition || (limitToArea && areaScope)
      ? (distanceFromHit ? "från träffen" : "från sökplatsen")
      : "från kartan";

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("street-rules") as unknown as { setData: (data: GeoFeatureCollection) => void } | undefined;
    if (!source) return;
    if (!areaScope || !limitToArea) {
      streetPlaceByIdRef.current = new Map();
      source.setData(emptyFeatureCollection());
      return;
    }

    const matches = filteredParking.filter((place) => place.source === "stockholm-open-data" && (place.positions?.length ?? 0) >= 2);
    streetPlaceByIdRef.current = new Map(matches.map((place) => [place.id, place]));
    // Klick på linjen öppnar platsen direkt (hanteras i kartinitieringen) –
    // hover-texterna från Leaflet är borttagna, all info finns i kortet.
    const features: GeoFeature[] = matches.map((place) => ({
      type: "Feature",
      properties: { id: place.id, color: placeColor(place), wide: (place.disabledSpaces ?? 0) > 0 ? 1 : 0 },
      geometry: { type: "LineString", coordinates: place.positions!.map(toLngLat) },
    }));
    source.setData({ type: "FeatureCollection", features });
  }, [areaScope, filteredParking, limitToArea, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const bounds = map.getBounds();
    const southWest = bounds.getSouthWest();
    const northEast = bounds.getNorthEast();
    const latPad = (northEast.lat - southWest.lat) * 0.12;
    const lngPad = (northEast.lng - southWest.lng) * 0.12;
    const south = southWest.lat - latPad;
    const north = northEast.lat + latPad;
    const west = southWest.lng - lngPad;
    const east = northEast.lng + lngPad;
    const placesInView = filteredParking.filter(
      (place) => place.lat >= south && place.lat <= north && place.lng >= west && place.lng <= east,
    );
    // När kartan är utzoomad och inget filter är valt visas bara namngivna platser,
    // garage och den lokala listan – annars dränks kartan av anonyma gatuparkeringsrader.
    // Väljer användaren ett filter (t.ex. handikapp) visas alltid hela urvalet.
    const showEverySource = mapZoom >= 14 || activeFilters.length > 0;
    // På en smalfonster får kartan inte fyllas av nålar – i utzoomat "Alla"-läge
    // visas bara de lokala taxestationerna och garagen, resten vid zoom/filter.
    const priorityCeiling = typeof window !== "undefined" && window.innerWidth < 700 ? 1 : 2;
    let markerPlaces = showEverySource
      ? placesInView
      : placesInView.filter((place) => markerPriority(place) <= priorityCeiling);
    // Stora datamängder skulle ge tusentals DOM-markörer och hackig karta. När antalet
    // överstiger taket behålls en markör per rutnät (ca 280 m) så att markörerna sprids
    // jämnt över kartvyn i stället för att klumpa ihop sig – resten syns när man zoomar in.
    const markerCap = mapZoom <= 11 ? 90 : mapZoom <= 12 ? 150 : mapZoom <= 13 ? 240 : mapZoom <= 14 ? 380 : MAX_VISIBLE_MARKERS;
    if (markerPlaces.length > markerCap) {
      const cellSize = mapZoom <= 12 ? 0.004 : mapZoom <= 13 ? 0.0025 : mapZoom <= 14 ? 0.0015 : 0.0009;
      const usedCells = new Set<string>();
      markerPlaces = [...markerPlaces]
        .sort((first, second) => {
          if (serviceTonightOnly && serviceTonightByPlace) {
            const serviceOrder = Number(!serviceTonightByPlace.has(first.id)) - Number(!serviceTonightByPlace.has(second.id));
            if (serviceOrder !== 0) return serviceOrder;
          }
          return markerPriority(first) - markerPriority(second)
            || distanceKm(viewCenter, [first.lat, first.lng]) - distanceKm(viewCenter, [second.lat, second.lng]);
        })
        .filter((place) => {
          const cell = `${Math.floor(place.lat / cellSize)}:${Math.floor(place.lng / cellSize)}`;
          if (usedCells.has(cell)) return false;
          usedCells.add(cell);
          return true;
        })
        .slice(0, markerCap);
    }
    placeByIdRef.current = new Map(markerPlaces.map((place) => [place.id, place]));
    syncMarkers(parkingMarkersRef.current, map, (id) => {
      const place = placeByIdRef.current.get(id);
      if (!place) return null;
      const { className, html } = parkingIcon(place, selectedParking?.id === id);
      const element = makeMarkerElement(className, html);
      element.title = place.name;
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        const current = placeByIdRef.current.get(id);
        if (!current) return;
        setSelectedZone(null);
        setClickedPosition(null);
        setSearchFocused(false);
        setSelectedParking(current);
      });
      return { element, lngLat: toLngLat([place.lat, place.lng]), anchor: "bottom" };
    }, markerPlaces.map((place) => place.id));
    // Vald markör växer – uppdatera markeringen utan att bygga om alla markörer.
    for (const [id, marker] of parkingMarkersRef.current) {
      marker.getElement().firstElementChild?.classList.toggle("is-selected", selectedParking?.id === id);
    }
  }, [activeFilters.length, filteredParking, mapZoom, selectedParking, serviceTonightByPlace, serviceTonightOnly, viewCenter, mapReady]);

  // Byt filter från snabbfilter, profilval eller "Alla". Alla filter är AND-kopplade
  // och kan kombineras (Garage+Elbil, Gata+Handikapp osv); "Alla" rensar allt.
  const selectCategory = (next: Category, fit = false, preserveContext = false) => {
    const filters: Category[] = next === "all" ? [] : [next];
    // Sökningen får inte försvinna för att man byter vy: den aktiva texten är en
    // del av användarens fråga, och ett chip till är ett till villkor – inte en
    // återställning. (Annars nollställs "Vasastaden" när man klickar Garage.)
    setActiveFilters(filters);
    if (next === "all") {
      // "Alla" är en återställning: inte bara filtren utan även kartbilden och
      // den gamla notisen. Annars står "från kartan" kvar medan avstånden
      // fortfarande räknas från en gammal sökposition.
      hideNotice();
      mapRef.current?.flyTo({ center: toLngLat(STOCKHOLM_CENTER), zoom: 13, duration: 900 });
    }
    if (next === "all") {
      setSelectedArea("all");
      setResidentDistrict("all");
      setEvMinPower(0);
      setEvConnector("all");
      setServiceTonightOnly(false);
    }
    if (!preserveContext) setLimitToArea(false);
    setSelectedParking(null);
    setClickedPosition(null);
    setSearchLocations([]);
    setSearchFocused(false);
    setPanelOpen(true);
    // Ett nytt val är en ny vy: sökplatsen och sidfönstret får inte följa med,
    // annars står "från sök" och "40 av N" kvar efter en återställning.
    setSearchPosition(null);
    setDistanceFromHit(false);
    setResultWindow({ key: "", limit: RESULTS_PAGE_SIZE });
    if (!preserveContext) {
      setQuery("");
      setQueryFilter("");
    }
    // "Alla" hämtar inget nytt – data från startskärmen räcker för hela listan.
    if (next === "all") return;
    if (typeof next !== "number") {
      void loadForFilters(filters);
    } else {
      setAreaLoading(true);
      void fetchAllOfficialRuleParking(["ptillaten"])
        .catch(() => showNotice("Taxeregler kunde inte uppdateras. Sparad data visas."))
        .finally(() => setAreaLoading(false));
    }
    if (fit && typeof next === "number" && mapRef.current) {
      const points = TAX_AREAS.filter((area) => area.tariff === next).flatMap((area) => area.positions);
      if (points.length) mapRef.current.fitBounds(boundsOf(points), { padding: 70, maxZoom: 13 });
    }
  };

  // Lägg till eller stäng ett enskilt filter utan att tappa övriga kombinationer
  // (Garage+Elbil, Gata+Handikapp, Gratis+Boende …). Aktivt filter stängs av vid
  // ny klick; Gratis och taxa är enkla val och ersätter varandra inbördes.
  const toggleFilter = (next: Category) => {
    const wasActive = activeFilters.includes(next);
    let filters: Category[];
    if (wasActive) {
      filters = activeFilters.filter((filter) => filter !== next);
    } else if (next === "free") {
      filters = [...activeFilters.filter((filter) => filter !== "free"), "free"];
    } else if (typeof next === "number") {
      filters = [...activeFilters.filter((filter) => typeof filter !== "number"), next];
    } else {
      filters = [...activeFilters, next];
    }
    setActiveFilters(filters);
    setSelectedParking(null);
    setClickedPosition(null);
    setSearchLocations([]);
    setSearchFocused(false);
    setPanelOpen(true);
    setResultWindow({ key: "", limit: RESULTS_PAGE_SIZE });
    // Ny taxa zoomar till taxeområdet som förut.
    if (!wasActive && typeof next === "number" && mapRef.current) {
      const points = TAX_AREAS.filter((area) => area.tariff === next).flatMap((area) => area.positions);
      if (points.length) mapRef.current.fitBounds(boundsOf(points), { padding: 70, maxZoom: 13 });
    }
    if (filters.length === 0) return;
    void loadForFilters(filters);
  };

  const geocodeSearchLocations = useCallback(async (rawValue: string, quiet = false): Promise<SearchLocation[]> => {
    const value = rawValue.trim();
    if (!value) return [];
    const requestId = ++geocodeRequestRef.current;
    setSearching(true);
    try {
      const elapsed = Date.now() - lastGeocodeRef.current;
      if (elapsed < 1100) await new Promise((resolve) => window.setTimeout(resolve, 1100 - elapsed));
      lastGeocodeRef.current = Date.now();
      const params = new URLSearchParams({
        q: value,
        format: "jsonv2",
        // Flygplatsen har flera egna anläggningar (P1, P2, långtid, terminal) –
        // med 5 svar blev det 3 rader i listan. Hämta fler och rensa senare.
        limit: "10",
        countrycodes: "se",
        addressdetails: "1",
        "accept-language": getLang(),
        bounded: "1",
        // Regional extent includes Märsta and Arlanda while keeping results bounded in Sweden.
        viewbox: "17.2,60.0,18.6,58.9",
      });
      const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Sökningen misslyckades");
      const result = (await response.json()) as Array<{
        display_name: string;
        lat: string;
        lon: string;
        type: string;
        address?: {
          postcode?: string;
          city?: string;
          town?: string;
          village?: string;
          municipality?: string;
          city_district?: string;
          suburb?: string;
        };
      }>;
      // Ett senare anrop (t.ex. förslag under skrivning) får inte skriva över listan,
      // men det här anropet får ändå ge sitt resultat till den som väntar på det.
      const stale = requestId !== geocodeRequestRef.current;
      const hasHouseNum = /^\s*.+\s+\d+\s*$/.test(value);
      const kept: { label: string; lat: number; lng: number }[] = [];
      const locations = result.flatMap((item) => {
        const raw = item.display_name.replace(/, Sverige$/, "");
        const parts = raw.split(",").map((s) => s.trim());
        const address = item.address;
        const locality = (/^164\s?\d\d/.test(address?.postcode ?? "") ? "Kista" : undefined)
          || address?.town || address?.village || address?.city
          || address?.city_district || address?.suburb || address?.municipality
          || parts.slice(1, 3).join(", ");
        // Husnumret får inte kasta bort anläggningens eget namn: "Arlanda Parkering
        // P1" och "…P2" är två förslag, men med bara sökorden + orten blir de en
        // och samma rad – och förslagslistan visar 3 rader av 5 platser.
        const firstPart = parts[0] ?? "";
        const name = hasHouseNum
          ? (normalize(firstPart) !== normalize(value) && firstPart.length > 3 ? `${firstPart}, ${locality}` : `${value}, ${locality}`)
          : raw;
        // Samma plats slås ihop, men två anläggningar med lika namn och olika
        // koordinater (Arlanda P1 och P2, ~200 m isär) är två förslag – inte ett.
        // Tidigare slog namnet ensamt ihop allt, vilket gav 3 rader av 5 platser.
        // Geokodaren ger ibland flera punkter för samma gata ("Slussen, Katarinavägen"
        // två gånger). Samma namn oavsett versal inom ~2 km är ett förslag; samma namn
        // längre bort är en annan plats och behålls.
        const label = name.toLowerCase().replace(/\s+/g, " ").trim();
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (kept.some((other) => other.label === label && distanceKm([other.lat, other.lng], [lat, lng]) < 2)) return [];
        kept.push({ label, lat, lng });
        return [{ name, lat, lng, type: item.type }];
      });
      if (!stale) setSearchLocations(locations);
      if (!stale && locations.length === 0 && !quiet) {
        showNotice("Ingen adress hittades i Stockholm");
      }
      return locations;
    } catch {
      if (requestId === geocodeRequestRef.current && !quiet) showNotice("Adressökningen kunde inte nås just nu");
      return [];
    } finally {
      if (requestId === geocodeRequestRef.current) setSearching(false);
    }
  }, [showNotice]);

  // Adressregistret (Nominatim) frågas alltid – inte bara när den lokala
  // parkeringssökningen är tom. Annars syns aldrig landmärken, områden och
  // adresser ("Spånga IP") så fort någon parkering råkar matcha samma ord,
  // och användaren får aldrig "parkering nära platsen". Förslagen visas
  // ovanför parkeringlistan, som Google Maps visar förslag + resultat.
  useEffect(() => {
    const value = query.trim();
    if (!searchFocused || !online || value.length < 3) return;
    if (/^taxa\s*[1-5]$/.test(normalize(value))) return;
    // Ett rent filterord ("garage", "gratis") är ingen plats – adressuppslaget
    // ska inte fråga efter det. Med filterord + plats ("Garage Vasastaden")
    // frågas platsdelen, så att adressen ändå hittas.
    const parsed = parseSearchQuery(value);
    if (parsed.filter && !parsed.text) return;
    const placeValue = parsed.filter ? (stripSearchFilterWord(value) || parsed.text) : value;
    if (placeValue.length < 3) return;
    // Gatusökningar behöver föreskrifterna – ladda dem medan vi väntar på
    // adressuppslaget. "Hämtar"-signalen håller kortotalen låst tills data
    // är på plats, så att antalet aldrig ändras tyst bakom användaren.
    setWarmLoading(true);
    void fetchAllOfficialRuleParking(["ptillaten"])
      .catch(() => {})
      .finally(() => setWarmLoading(false));
    const timer = window.setTimeout(() => { void geocodeSearchLocations(placeValue, true); }, 550);
    return () => window.clearTimeout(timer);
  }, [fetchAllOfficialRuleParking, geocodeSearchLocations, online, query, searchFocused]);

  // Sökankaret ska bestämmas av texten, inte av i vilken ordning filter och text valdes.
  // Tidigare valdes ankarplatsen bland de *filtrerade* träffarna, vilket gjorde
  // "Gratis → Sveavägen" till 20 m och "Sveavägen → Gratis" till 1,9 km för samma
  // plats. Nu väljs den bland alla textträffar, slagna mot GPS:en eller kartvyn
  // (aldrig mot en tidigare sökposition), med fast turordning vid lika avstånd.
  const anchorOfTextHits = (text: string): ParkingPlace | null => {
    const reference = userPosition || viewCenter;
    let best: ParkingPlace | null = null;
    let bestKey = Number.POSITIVE_INFINITY;
    displayParking.forEach((place) => {
      if (!matchesSearchText(place, text)) return;
      // 50 m-rutnät avgör avståndet, därefter träffsäkerheten – och namnet som
      // sista utväg, så att två lika nära platser alltid ger samma ankar.
      const bucket = Math.round(distanceKm(reference, [place.lat, place.lng]) / 0.05);
      const key = bucket * 100 + searchRelevance(place, text);
      if (key < bestKey || (key === bestKey && (!best || place.id < best.id))) {
        best = place;
        bestKey = key;
      }
    });
    return best;
  };

  // Vad var det actually för sorters platser sökningen gav? Det sägs öppet i
  // stället för att låta listan se godtycklig ut ("Marsta" = bara laddplatser).
  // Så länge en fritexträff ligger över listan ska avstånden räknas från en av
  // träffarna. Ankaret sätts vid söktillfället, men en sida som laddats färdigt
  // eller ett fält som fyllts utan att skickas kan stå med text i rubriken och
  // utan sökposition – då får korten inte påstå "från kartans mitt" medan
  // kartan redan har flugit till sökresultatet. Ankaret är samma träffa som
  // sökningen skulle ha valt, så ordningen filter/text spelar ingen roll.
  useEffect(() => {
    const phrase = searchText.trim();
    if (!phrase || userPosition) return;
    // Ankaret slås upp på den fras listan FAKTISKT filtrerar på. Söker man
    // "RB Ymer" utan träff planeras om till "Ymer", och utan den omskrivningen
    // blev ingen sökposition satt – korten fick stå med "8,7 km från kartan"
    // medan kartan redan hade flugit till Ymervägen.
    const anchor = anchorOfTextHits(searchPlan.phrase.trim() || phrase);
    if (!anchor) {
      // Ingen lokal träff för den här texten – en gammal sökplats (t.ex. Älta)
      // får inte stå kvar som "sökt adress" medan en ny sökning pågår. Har
      // adressförslagen ett svar sätter deras effekt sökplatsen i stället.
      if (searchPosition) setSearchPosition(null);
      return;
    }
    // Redan ankar vid samma plats (under 50 m) – inget att hämta, och effekten
    // får inte gå i loop. Ankaret måste däremot FÖLJA med när texten byts: har
    // man sökt "Arlanda" och sedan skriver "Ymervägen 55" kan korten inte behålla
    // avstånden från den gamla sökplatsen medan listan redan visar den nya.
    if (searchPosition && distanceKm(searchPosition, [anchor.lat, anchor.lng]) < 0.05) return;
    setSearchPosition([anchor.lat, anchor.lng]);
    setDistanceFromHit(true);
    // Kartan ska visa det sökta stället, inte en gammal plats: flyg till ankaret
    // när det ligger långt från nuvarande vy. Små justeringar vid fortsatt
    // skrivande (under 1 km) flyttar inte kameran om och om igen.
    const map = mapRef.current;
    if (map && mapReadyRef.current && distanceKm(toLatLng(map.getCenter()), [anchor.lat, anchor.lng]) > 1) {
      map.flyTo({ center: toLngLat([anchor.lat, anchor.lng]), zoom: 16, duration: 1150 });
    }
    // displayParking.length står med för att ankaret kan dyka upp först när en
    // källa hunnit komma – annars blir effekten liggande och kör varje render.
  }, [searchPlan.phrase, searchPosition, searchText, userPosition, displayParking.length, mapReady]);

  // När den lokala sökningen inte har någon träff är adressförslagen själva
  // sökresultatet ("Spånga IP"): sökplatsen och kartan ska då peka på det
  // översta förslaget direkt – inte stå kvar på en tidigare plats (Älta) tills
  // användaren klickat. Finns ett lokalt ankar vinner det (avstånden mäts från
  // träffen); ett klick på ett förslag flyttar ändå dit.
  const suggestionFlyRef = useRef("");
  useEffect(() => {
    if (searchLocations.length === 0 || userPosition) return;
    const phrase = searchText.trim();
    if (phrase && anchorOfTextHits(searchPlan.phrase.trim() || phrase)) return;
    const top = searchLocations[0];
    const target: LatLng = [top.lat, top.lng];
    if (!searchPosition || distanceKm(searchPosition, target) >= 0.05) {
      setSearchPosition(target);
      setDistanceFromHit(false);
    }
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    if (distanceKm(toLatLng(map.getCenter()), target) <= 1) return;
    // En flygning per förslag – effekten körs om när sökplatsen sätts, och en
    // omstartad flyTo mitt under flygningen skulle rycka kameran.
    const flyKey = `${query}|${top.lat},${top.lng}`;
    if (suggestionFlyRef.current === flyKey) return;
    suggestionFlyRef.current = flyKey;
    map.flyTo({ center: toLngLat(target), zoom: 16, duration: 1200 });
  }, [searchLocations, searchPosition, searchText, searchPlan.phrase, userPosition, displayParking.length, query]);

  const hitKindHint = (places: ParkingPlace[]) => {
    if (places.length === 0) return "";
    if (places.length === 1) return isChargingFacility(places[0]) ? ". Träffen är en laddplats." : "";
    if (places.every((place) => isChargingFacility(place))) return ". Träffarna är laddplatser.";
    // Blandade träffar sägs som det de är – tystnad fick listan att se godtycklig ut.
    const chargingCount = places.filter((place) => isChargingFacility(place)).length;
    if (chargingCount > 0 && chargingCount < places.length) {
      const otherCount = places.length - chargingCount;
      return `. Träffarna är ${chargingCount} ${chargingCount === 1 ? "laddplats" : "laddplatser"} och ${otherCount} ${otherCount === 1 ? "annan plats" : "andra platser"}.`;
    }
    if (places.every((place) => isGarageLikePlace(place))) {
      const unverified = places.every((place) => /pris ej|ej verifierat/i.test(place.priceText ?? "") || placeTariffLabel(place) === "Pris ej verifierat");
      return unverified ? ". Träffarna är parkeringshus utan verifierat pris." : ". Träffarna är parkeringshus.";
    }
    return "";
  };

  const handleSearch = async (event: FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    setPanelOpen(true);
    setSearchLocations([]);
    if (!value) return;

    const tariffMatch = normalize(value).match(/^taxa\s*([1-5])$/);
    if (tariffMatch) {
      selectCategory(Number(tariffMatch[1]) as TariffId, true);
      setQuery("");
      return;
    }
    if (["gratis", "gratis parkering"].includes(normalize(value))) {
      selectCategory("free");
      setQuery("");
      return;
    }
    if (["garage", "parkeringsgarage"].includes(normalize(value))) {
      selectCategory("garage");
      setQuery("");
      return;
    }
    if (["handikapp", "handikapparkering", "disabled", "rörelsehindrad"].includes(normalize(value))) {
      selectCategory("disabled");
      setQuery("");
      return;
    }
    if (["elbil", "laddplats", "el", "ladda", "ev"].includes(normalize(value))) {
      selectCategory("ev");
      setQuery("");
      return;
    }
    if (["mc", "motorcykel", "mc parkering", "motorcykelparkering"].includes(normalize(value))) {
      selectCategory("mc");
      setQuery("");
      return;
    }
    if (["boende", "boendeparkering", "resident"].includes(normalize(value))) {
      selectCategory("resident");
      setQuery("");
      return;
    }
    if (["stadnatt", "servicetid", "servicedag", "service"].includes(normalize(value))) {
      setServiceTonightOnly(true);
      setPanelOpen(true);
      setQuery("");
      setQueryFilter("");
      showNotice("Visar gator med tolkad servicetid inom det närmaste dygnet");
      return;
    }

    // Fritextsökning kan slå mot gatuföreskrifterna, som inte hämtas förrän
    // något filter väljs. Ladda dem med "Hämtar"-signalen så att "Holländargatan"
    // inte får noll träffar på en färsk start och kortotalen inte ändras i smyg
    // (skyddas av loadedGlobalRulesRef).
    setWarmLoading(true);
    void fetchAllOfficialRuleParking(["ptillaten"])
      .catch(() => {})
      .finally(() => setWarmLoading(false));

    // Filterord + plats i samma sökning ("Gratis Sveavägen", "Garage Vasastaden",
    // "Gratis nu") – filtret tillämpas och resten söks som text. Påhittas inget
    // filterord lämnas sökningen orörd.
    const parsed = parseSearchQuery(value);
    if (parsed.filter) {
      // Sökordet är ett filter ("gata", "gratis", "garage"). Det LÄGGER SIG
      // till de chips som redan är valda – den som har "Gratis" påslaget och
      // sedan söker "gata" ska få gratis gatuparkering, inte en lista där
      // gratisfiltret tyst försvann.
      const searchFilter = parsed.filter as Category;
      const nextFilters = activeFilters.includes(searchFilter) ? [...activeFilters] : [...activeFilters, searchFilter];
      setActiveFilters(nextFilters);
      setPanelOpen(true);
      setSelectedParking(null);
      setClickedPosition(null);
      setSearchLocations([]);
      setSearchFocused(false);
      setSearchPosition(null);
      setDistanceFromHit(false);
      setResultWindow({ key: "", limit: RESULTS_PAGE_SIZE });
      void loadForFilters(nextFilters);
      if (!parsed.text) {
        setQuery(value);
        setQueryFilter("");
        const filterHits = displayParking.filter((place) => matchesActiveFilters(place, nextFilters)).length;
        if (filterHits === 0) {
          showNotice(`Inga platser matchar ${nextFilters.map((filter) => categoryLabel(filter)).join(" + ")}`, {
            label: "Ta bort filter",
            run: () => {
              setActiveFilters([]);
              setQuery("");
              setQueryFilter("");
              setPanelOpen(true);
            },
          });
        }
        return;
      }
      if (parsed.text) {
        // Användarens egen text står kvar i fältet – det är bara platsdelen som
        // filtreras, inte en småbokstavsvariant av hela sökningen.
        const placePart = stripSearchFilterWord(value) || parsed.text;
        setQuery(value);
        setQueryFilter(placePart);
        const comboMatches = displayParking
          .filter((place) => matchesActiveFilters(place, nextFilters) && matchesSearchText(place, placePart))
          .map((place) => ({ place, distance: distanceKm(focusPosition, [place.lat, place.lng] as LatLng) }))
          .sort((first, second) => first.distance - second.distance);
        // Ankarn väljs på platsdelen aleen – samma oavsett om filtret sattes
        // före eller efter texten.
        const anchor = anchorOfTextHits(placePart) ?? comboMatches[0]?.place;
        if (anchor) {
          setSearchPosition([anchor.lat, anchor.lng]);
          setDistanceFromHit(false);
          mapRef.current?.flyTo({ center: toLngLat([anchor.lat, anchor.lng]), zoom: 16, duration: 1150 });
          setPanelOpen(true);
          // Inga antal i notisen – listan räknar dem mot displayResults.
          showNotice(`Träffar på "${value}" – avstånden räknas från "${placePart}"`);
        } else if (online) {
          // Inga lokala träffar på platsdelen – låt adressuppslaget ta över i
          // stället för att påstå att inget finns ("Gratis Sveavägen" osv).
          await geocodeSearchLocations(parsed.text);
        }
        return;
      }
      selectCategory(parsed.filter);
      setQuery("");
      return;
    }

    // Fritext utan filterord: filtret användaren valt gäller kvar, så att
    // "Gratis" + "Sveavägen" ger samma träffar i båda ordningarna. context
    // (adressval, detalj, områdesgräns, sidfönster) nollställs – bara filtren
    // överlever. Är kombinationen tom sägs det öppet i stället för att filtret
    // tyst nollställs, och erbjudandet att ta bort filtret ligger i notisen.
    setSelectedParking(null);
    setClickedPosition(null);
    setSearchLocations([]);
    setSearchFocused(false);
    setLimitToArea(false);
    setPanelOpen(true);
    setResultWindow({ key: "", limit: RESULTS_PAGE_SIZE });
    // Adressregistret kan ha exakt den plats användaren skrev ("Spånga IP") även
    // när parkeringskorten bara matchar delar av sökningen ("Spånga"). Då är det
    // den platsen som ska visas, inte en lista med notisen att ingen plats matchar.
    // Samma pool som listans förbehåll (filteredBeforeQuery) – annars säger de olika saker.
    const wholePlan = buildSearchPlan(filteredBeforeQuery, value);
    if (wholePlan.partial && online) {
      const addresses = await geocodeSearchLocations(value, true);
      const needles = normalize(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const exact = addresses.find((location) => {
        const words = new Set(normalize(location.name).split(/[^\p{L}\p{N}]+/u));
        return needles.length > 0 && needles.every((needle) => words.has(needle));
      });
      if (exact) {
        await chooseSearchLocation(exact);
        return;
      }
    }
    const textPlaces = displayParking.filter((place) => matchesSearchText(place, value)
      && matchesActiveFilters(place, activeFilters));
    if (textPlaces.length === 0) {
      const unfilteredHits = displayParking.filter((place) => matchesSearchText(place, value)).length;
      if (unfilteredHits > 0) {
        setQuery(value);
        setQueryFilter(value);
        showNotice(`${unfilteredHits} träffar på "${value}" – men inga av dem matchar ${filterLabel}`, {
          label: "Ta bort filter",
          run: () => {
            setActiveFilters([]);
            setQuery(value);
            setQueryFilter(value);
            setPanelOpen(true);
          },
        });
        return;
      }
    }
    const anchorPlace = anchorOfTextHits(value);
    const textMatches = markConflictingStreetRates(collapseIdenticalEntries(textPlaces))
      .map((place) => ({
        place,
        relevance: searchRelevance(place, value),
        distance: distanceKm(anchorPlace ? [anchorPlace.lat, anchorPlace.lng] : focusPosition, [place.lat, place.lng] as LatLng),
      }))
      .sort((first, second) => first.distance - second.distance || first.relevance - second.relevance)
      .map(({ place, distance }) => ({ place, distance }));
    if (textMatches.length > 0) {
      setQuery(value);
      setQueryFilter(value);
      const closest = anchorPlace ?? textMatches[0].place;
      // Avstånden måste utgå från det sökta stället, inte från kartans mitt
      // – annars står det "34,2 km" för träffar i Märsta.
      setSearchPosition([closest.lat, closest.lng]);
      setDistanceFromHit(false);
      mapRef.current?.flyTo({ center: toLngLat([closest.lat, closest.lng]), zoom: 16, duration: 1150 });
      // Detaljen öppnas MEDVETET inte: den döljer listan och dess antal.
      setPanelOpen(true);
      // Notisen nämner inga antal: listans rubrik och förbehåll räknar
      // displayResults, och ett tal i en notis skulle kunna motsäga dem.
      showNotice(`Träffar på "${value}" – avstånden räknas från närmaste träffen`);
      return;
    }
    // Ett enda ord som ingen förteckning innehåller ("RB Ymer") får inte lämna
    // användaren med en gammal sökplats, en karta på fel ställe och en notis om att
    // inget hittades. Prova frasen utan ordet, fäst kartan vid träffen och säg vilken
    // fras som matchade. Adressregistret frågas tyst, så att det aldrig kan motsäga
    // listan som redan ligger där.
    const filteredPool = displayParking.filter((place) => matchesActiveFilters(place, activeFilters));
    const plan = buildSearchPlan(filteredPool, value);
    if (plan.partial) {
      const partialPlaces = filteredPool.filter((place) => matchesSearchText(place, plan.phrase));
      const partialAnchor = anchorOfTextHits(plan.phrase);
      const partialMatches = markConflictingStreetRates(collapseIdenticalEntries(partialPlaces))
        .map((place) => ({
          place,
          relevance: searchRelevance(place, plan.phrase),
          distance: distanceKm(partialAnchor ? [partialAnchor.lat, partialAnchor.lng] : focusPosition, [place.lat, place.lng] as LatLng),
        }))
        .sort((first, second) => first.distance - second.distance || first.relevance - second.relevance)
        .map(({ place, distance }) => ({ place, distance }));
      if (partialMatches.length > 0) {
        setQuery(value);
        setQueryFilter(value);
        const closest = partialAnchor ?? partialMatches[0].place;
        setSearchPosition([closest.lat, closest.lng]);
        setDistanceFromHit(true);
        mapRef.current?.flyTo({ center: toLngLat([closest.lat, closest.lng]), zoom: 16, duration: 1150 });
        setPanelOpen(true);
        // Antalen står bara i listan (searchKindCaveat mot displayResults) –
        // en notis med egna siffror skulle kunna motsäga rubriken på samma skärm.
        showNotice(`Ingen plats matchar hela sökningen "${value}" – listan visar träffarna på "${plan.phrase}". Avstånden räknas från närmaste träffen`);
        if (online) void geocodeSearchLocations(value, true);
        return;
      }
    }

    if (!online) {
      showNotice("Adressökning kräver internet. Sparade parkeringar går att söka offline.");
      return;
    }

    await geocodeSearchLocations(value);
  };

  const chooseSearchLocation = async (location: SearchLocation) => {
    const position: LatLng = [location.lat, location.lng];
    const scope: AreaScope = { center: position, label: location.name.split(",")[0], radiusKm: AREA_SEARCH_RADIUS_KM };
    setSearchPosition(position);
    setDistanceFromHit(false);
    setAreaScope(scope);
    setLimitToArea(true);
    setClickedPosition(null);
    setSearchFocused(false);
    setQuery("");
    setQueryFilter("");
    setSearchLocations([]);
    mapRef.current?.flyTo({ center: toLngLat(position), zoom: 16, duration: 1200 });
    setAreaLoading(true);
    try {
      await Promise.all([
        fetchNearbyOsmParking(scope),
        fetchOfficialRuleParking(["ptillaten", "prorelsehindrad", "pmotorcykel"], scope),
        fetchApiParking(),
      ]);
      showNotice(`Parkeringar nära ${scope.label} har hämtats`);
    } catch {
      showNotice("Alla parkeringar i området kunde inte hämtas. Sparad data visas.");
    } finally {
      setAreaLoading(false);
    }
  };

  const updateUserLocation = useCallback((next: LatLng, accuracy: number, followRoute = false, gpsHeading?: number | null) => {
    setUserPosition(next);
    setSearchPosition(null);
    setDistanceFromHit(false);
    // Riktning: GPS-heading i första hand, annars bäring från förra punkten när bilen
    // rört sig, annars bäring mot nästa ruttpunkt. Behåll senaste riktningen vid stillastående.
    if (followRoute) {
      let heading = headingRef.current;
      const movedFromLast = lastPosRef.current ? distanceKm(lastPosRef.current, next) * 1000 : Number.POSITIVE_INFINITY;
      if (gpsHeading != null && Number.isFinite(gpsHeading) && (movedFromLast > 5 || lastPosRef.current == null)) {
        heading = ((gpsHeading % 360) + 360) % 360;
      } else if (lastPosRef.current) {
        const movedMeters = distanceKm(lastPosRef.current, next) * 1000;
        if (movedMeters > 6) heading = bearingBetween(lastPosRef.current, next);
        else {
          const activeRoute = routeInfoRef.current;
          if (activeRoute?.positions?.length) {
            const { nearestMeters } = routeProgress(next, activeRoute.positions);
            if (nearestMeters < 200) {
              let nearestIndex = 0;
              let best = Number.POSITIVE_INFINITY;
              activeRoute.positions.forEach((routePosition, index) => {
                const meters = distanceKm(next, routePosition) * 1000;
                if (meters < best) {
                  best = meters;
                  nearestIndex = index;
                }
              });
              const ahead = activeRoute.positions[Math.min(nearestIndex + 2, activeRoute.positions.length - 1)];
              if (ahead && distanceKm(next, ahead) * 1000 > 8) heading = bearingBetween(next, ahead);
            }
          }
        }
      }
      headingRef.current = heading;
    }
    lastPosRef.current = next;
    const map = mapRef.current;
    if (map && mapReadyRef.current) {
      const accuracySource = map.getSource("accuracy") as unknown as { setData: (data: GeoFeatureCollection) => void } | undefined;
      accuracySource?.setData({
        type: "FeatureCollection",
        features: [{
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: circlePolygon(next, Math.min(accuracy, 220)) },
        }],
      });
      // I körläge: modern bil med nos i färdriktningen. Annars: vanlig blå prick.
      const { className, html } = followRoute ? drivingCarIcon(headingRef.current) : userIcon();
      const element = makeMarkerElement(className, html);
      element.title = followRoute ? "Din bil – körläge" : "Din position";
      userMarkerRef.current?.remove();
      userMarkerRef.current = new MapLibreMarker({ element }).setLngLat(toLngLat(next)).addTo(map);
    }
    // Följ bilen men rör aldrig zoomen här – höjden bestämmer du själv med +/– och den
    // ligger kvar tills du ändrar den igen. I 3D-läge lutas kartan och vrids efter
    // färdriktningen som i Google Maps/Waze; i 2D-läge hålls den platt och norr-upp.
    if (followRoute && map) {
      if (map3dRef.current) {
        map.easeTo({ center: toLngLat(next), bearing: headingRef.current, pitch: DRIVING_PITCH, duration: 500 });
      } else {
        map.easeTo({ center: toLngLat(next), bearing: 0, pitch: 0, duration: 500 });
      }
    }
  }, []);

  // Schemalägg framtida bakgrundsnotis i native-appen så påminnelsen ringer även när appen är stängd.
  useEffect(() => {
    if (!parkedCar?.reminder || !parkedCarTariff) {
      void cancelScheduledNotification("parksthlm-parked-car");
      return;
    }
    const lead = reminderLeadOf(parkedCar);
    const boundary = nextFreeBoundary(parkedCarTariff, wallNow);
    if (!boundary) {
      void cancelScheduledNotification("parksthlm-parked-car");
      return;
    }
    const message = boundary.amount === 0
      ? `Gratis parkering från ${formatClock(boundary.at)}.`
      : `Avgiften börjar ${formatClock(boundary.at)} med ${boundary.amount} kr/tim – flytta bilen eller betala.`;
    // Schemaläggningen gäller en verklig tidpunkt – klockslaget måste omvandlas.
    void scheduleNotificationAt("Din parkerade bil", message, "parksthlm-parked-car",
      stockholmWallToInstant(boundary.at) - lead * 60_000);
  }, [parkedCar, parkedCarTariff, wallNow]);

  // Schemalägg framtida bakgrundsnotis för P-skivan (10 min varning + när tiden går ut).
  useEffect(() => {
    if (!discTimer) {
      void cancelScheduledNotification("parksthlm-disc-warn");
      void cancelScheduledNotification("parksthlm-disc");
      return;
    }
    const warnAt = discTimer.endsAt - DISC_WARN_MINUTES * 60_000;
    void scheduleNotificationAt(
      "Din parkerade bil",
      `${DISC_WARN_MINUTES} min kvar på P-skivan (${discTimer.placeName}).`,
      "parksthlm-disc-warn",
      warnAt,
    );
    void scheduleNotificationAt(
      "Din parkerade bil",
      `P-skivan har gått ut (${discTimer.placeName}). Flytta bilen.`,
      "parksthlm-disc",
      discTimer.endsAt,
    );
  }, [discTimer]);

  const locateUser = () => {
    setLocating(true);
    void getCurrentLocation().then(
      (position) => {
        const next: LatLng = [position.lat, position.lng];
        updateUserLocation(next, position.accuracy);
        setClickedPosition(null);
        setLocating(false);
        mapRef.current?.flyTo({ center: toLngLat(next), zoom: 16, duration: 1200 });
        void fetchOfficialRuleParking(
          ["ptillaten", "prorelsehindrad", "pmotorcykel"],
          { center: next, label: "din position", radiusKm: AREA_SEARCH_RADIUS_KM },
        );
        showNotice("GPS-position hittad", {
          label: "Parkera här",
          run: () => quickParkAtPosition(next),
        });
      },
      (error: unknown) => {
        setLocating(false);
        showNotice(locationErrorMessage(error));
      },
    );
  };

  const calculateRoute = useCallback(async (destination: ParkingPlace, start: LatLng, tracking: boolean) => {
    setRouteLoading(true);
    const map = mapRef.current;
    const routeSource = map?.getSource("route") as unknown as { setData: (data: GeoFeatureCollection) => void } | undefined;
    routeSource?.setData(emptyFeatureCollection());
    const drawRoute = (positions: LatLng[], fallback: boolean, distance: number, minutes: number, steps: NavigationStep[] = []) => {
      routeSource?.setData({
        type: "FeatureCollection",
        features: [{
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: positions.map(toLngLat) },
        }],
      });
      // Streckad linje när bara fågelvägen kan visas (offline).
      // Heldragen linje normalt ([1, 0] = streck utan mellanrum), streckad för fågelvägen.
      map?.setPaintProperty("route-line", "line-dasharray", fallback ? [2, 2.2] : [1, 0]);
      const willTrack = tracking && !fallback;
      if (willTrack) {
        // Visa bilen direkt vid startpunkten; annars syns den först när GPS-spårningen ger en ny punkt.
        updateUserLocation(positions[0], 20, true);
        // Körläge: starta på din sparade höjd i stället för att zooma ut till hela rutten.
        // Omdirigeringar under körning rör inte zoomen alls.
        const isReroute = routeInfoRef.current?.tracking === true;
        if (!isReroute) {
          map?.flyTo({
            center: toLngLat(positions[0]),
            zoom: drivingZoomRef.current,
            bearing: map3dRef.current ? headingRef.current : 0,
            pitch: map3dRef.current ? DRIVING_PITCH : 0,
            duration: 1000,
          });
        }
      } else {
        map?.fitBounds(boundsOf(positions), { padding: { top: 90, bottom: 170, left: 420, right: 70 }, maxZoom: 17 });
      }
      setRouteInfo({ distance, minutes, fallback, destination, positions, steps, currentStep: 0, remainingMeters: distance * 1000, tracking: willTrack, arrived: false });
      setSelectedParking(null);
    };

    try {
      if (!online) throw new Error("offline");
      const url = `https://router.project-osrm.org/route/v1/driving/${start[1]},${start[0]};${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=true`;
      const response = await fetch(url);
      if (!response.ok) throw new Error("route");
      const data = (await response.json()) as {
        routes?: Array<{
          distance: number;
          duration: number;
          geometry: { coordinates: [number, number][] };
          legs?: Array<{ steps?: Array<{ distance: number; name?: string; maneuver?: { type?: string; modifier?: string; exit?: number; location?: [number, number] } }> }>;
        }>;
      };
      const route = data.routes?.[0];
      if (!route) throw new Error("route");
      const positions = route.geometry.coordinates.map(([lng, lat]) => [lat, lng] as LatLng);
      const steps = (route.legs ?? []).flatMap((leg) => leg.steps ?? []).flatMap((step): NavigationStep[] => {
        const location = step.maneuver?.location;
        if (!location || !Number.isFinite(location[0]) || !Number.isFinite(location[1])) return [];
        return [{
          instruction: navigationInstruction(step.maneuver?.type, step.maneuver?.modifier, step.name, step.maneuver?.exit),
          distance: step.distance,
          location: [location[1], location[0]],
        }];
      });
      drawRoute(positions, false, route.distance / 1000, route.duration / 60, steps);
    } catch {
      const direct = distanceKm(start, [destination.lat, destination.lng]);
      drawRoute([start, [destination.lat, destination.lng]], true, direct, (direct / 25) * 60);
      showNotice("Visar fågelvägen. Vägrutt kräver internet.");
    } finally {
      setRouteLoading(false);
    }
  }, [online, showNotice, updateUserLocation]);

  const clearRoute = () => {
    const map = mapRef.current;
    const wasTracking = routeInfoRef.current?.tracking === true;
    (map?.getSource("route") as unknown as { setData: (data: GeoFeatureCollection) => void } | undefined)?.setData(emptyFeatureCollection());
    // Räta upp kartan igen efter körläget – men bara om vi faktiskt körde, så att en
    // manuellt lutad/vriden karta i normalläge lämnas orörd.
    if (wasTracking) map?.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    setRouteInfo(null);
  };

  // All vägvisning sköts av Google Maps/Waze: knappen öppnar bara valet.
  const buildRoute = (destination: ParkingPlace) => setNavTarget(destination);

  useEffect(() => {
    if (!routeInfo?.tracking || routeInfo.arrived) return;
    const stopWatching = watchLocation(
      (position) => {
        const next: LatLng = [position.lat, position.lng];
        updateUserLocation(next, position.accuracy, true, position.heading);
        const activeRoute = routeInfoRef.current;
        if (!activeRoute?.tracking) return;

        const { nearestMeters, remainingMeters } = routeProgress(next, activeRoute.positions);
        const arrived = distanceKm(next, [activeRoute.destination.lat, activeRoute.destination.lng]) * 1000 < 35;
        let currentStep = activeRoute.currentStep;
        while (currentStep < activeRoute.steps.length - 1 && distanceKm(next, activeRoute.steps[currentStep].location) * 1000 < 35) currentStep += 1;
        setRouteInfo({ ...activeRoute, currentStep, remainingMeters, tracking: !arrived, arrived });

        if (arrived) {
          showNotice("Du är framme vid parkeringen");
          return;
        }
        if (!activeRoute.fallback && nearestMeters > 90 && Date.now() - lastRerouteRef.current > 15_000) {
          lastRerouteRef.current = Date.now();
          showNotice("Du har lämnat rutten — räknar om");
          void calculateRoute(activeRoute.destination, next, true);
        }
      },
      () => showNotice("GPS-spårning avbröts. Kontrollera platsbehörigheten."),
    );
    return stopWatching;
  }, [calculateRoute, routeInfo?.arrived, routeInfo?.tracking, showNotice, updateUserLocation]);

  const dismissPwaInstall = () => {
    sessionStorage.setItem(PWA_INSTALL_DISMISSAL_KEY, "true");
    setPwaInstallOpen(false);
  };

  const handlePwaInstall = async () => {
    if (installPlatform === "ios") {
      setPwaInstallOpen(false);
      return;
    }

    if (manualInstallHelp) {
      setPwaInstallOpen(false);
      return;
    }

    const prompt = deferredPromptRef.current ?? ((window as any).__ipp as BeforeInstallPromptEvent | null);
    if (!prompt) {
      setManualInstallHelp(true);
      return;
    }

    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      deferredPromptRef.current = null;
      (window as any).__ipp = null;
      setCanInstall(false);
      setPwaInstallOpen(false);

      if (outcome === "accepted") {
        showNotice("Appen installerad!");
      } else {
        sessionStorage.setItem(PWA_INSTALL_DISMISSAL_KEY, "true");
      }
    } catch {
      deferredPromptRef.current = null;
      (window as any).__ipp = null;
      setManualInstallHelp(true);
    }
  };

  const saveOffline = async () => {
    trackEvent(isStandalone ? "Offline-data sparad" : "Spara offline");
    if (!isStandalone && isIosDevice()) {
      setCanInstall(true);
      setInstallPlatform("ios");
      setPwaInstallOpen(true);
      return;
    }

    if (deferredPromptRef.current) {
      deferredPromptRef.current.prompt();
      const { outcome } = await deferredPromptRef.current.userChoice;
      if (outcome === "accepted") {
        showNotice("Appen installerad!");
      }
      deferredPromptRef.current = null;
      setCanInstall(false);
    } else {
      const map = mapRef.current;
      setOfflineTiles(map ? collectOfflineTileUrls({
        north: map.getBounds().getNorth(),
        south: map.getBounds().getSouth(),
        east: map.getBounds().getEast(),
        west: map.getBounds().getWest(),
      }) : []);
      setOfflineDialogOpen(true);
    }
  };

  const startOfflineDownload = async () => {
    if (offlineProgress || offlineDownloadRef.current) return;  // Already downloading
    setOfflineDialogOpen(false);
    const urls = offlineTiles;
    if (!urls.length) { showNotice("Kunde inte beräkna kartrutor."); return; }
    if (urls.length > MAX_OFFLINE_TILES) {
      showNotice(`Området är för stort för offline-nedladdning. Zooma in och försök igen (max ${MAX_OFFLINE_TILES} rutor).`);
      return;
    }
    offlineDownloadRef.current = true;
    setOfflineProgress({ cached: 0, total: urls.length });
    const finishOffline = () => {
      localStorage.setItem("parksthlm-offline-ready", "true");
      setOfflineReady(true);
      setOfflineProgress(null);
      offlineDownloadRef.current = false;
      showNotice("Offline-läge klart!");
    };

    // Den inbyggda appen körs på capacitor:// och har ingen service worker. Där sparas
    // kartrutorna i telefonens IndexedDB i stället och läses tillbaka via
    // transformRequest (se src/tile-cache.ts) – offline-läget fungerar likadant.
    if (isNativeApp()) {
      try {
        await downloadTiles(urls, (cached, total) => setOfflineProgress({ cached, total }));
        finishOffline();
      } catch {
        setOfflineProgress(null);
        showNotice("Kunde inte starta nedladdningen.");
      } finally {
        offlineDownloadRef.current = false;
      }
      return;
    }

    let handler: ((e: MessageEvent) => void) | undefined;
    try {
      const registration = await navigator.serviceWorker!.ready;
      handler = (e: MessageEvent) => {
        if (e.data?.type === "OFFLINE_PROGRESS") {
          setOfflineProgress({ cached: e.data.cached, total: e.data.total });
          if (e.data.cached >= e.data.total) {
            if (handler) navigator.serviceWorker.removeEventListener("message", handler);
            finishOffline();
          }
        }
      };
      navigator.serviceWorker.addEventListener("message", handler);
      registration.active?.postMessage({ type: "PREPARE_OFFLINE", urls });
    } catch {
      // Lyssnaren ska bort även när starten misslyckas, annars ligger den kvar.
      if (handler) navigator.serviceWorker.removeEventListener("message", handler);
      offlineDownloadRef.current = false;
      setOfflineProgress(null);
      showNotice("Kunde inte starta nedladdningen.");
    }
  };

  const showParking = (place: ParkingPlace) => {
    setSelectedZone(null);
    setSelectedParking(place);
    mapRef.current?.flyTo({ center: toLngLat([place.lat, place.lng]), zoom: Math.max(mapRef.current?.getZoom() ?? 15, 15), duration: 800 });
  };

  const isFavorite = (place: ParkingPlace) => favorites.some((favorite) => favorite.id === place.id);

  const toggleFavorite = (place: ParkingPlace) => {
    if (isFavorite(place)) {
      setFavorites((current) => current.filter((favorite) => favorite.id !== place.id));
      showNotice("Parkeringen togs bort från favoriter");
      return;
    }
    setFavorites((current) => [...current, place]);
    trackEvent("Favorit sparad");
    showNotice("Parkeringen sparades som favorit");
  };

  const showFavorite = (place: ParkingPlace) => {
    setFavoritesOpen(false);
    setPanelOpen(false);
    showParking(place);
  };

  // Delbar länk till en parkering: ?spot=<id>&lat=...&lng=...&title=...
  // Id:t öppnar exakt plats i appen, koordinaterna är reserv om datan saknas.
  const shareUrlFor = (place: ParkingPlace) => {
    const params = new URLSearchParams({
      spot: place.id,
      lat: place.lat.toFixed(5),
      lng: place.lng.toFixed(5),
      title: place.name,
    });
    return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
  };

  const shareParking = async (place: ParkingPlace) => {
    const price = place.free
      ? "Gratis"
      : isTariffId(place.tariff)
        ? `${placeTariffLabel(place)} – ${getCurrentPrice(place.tariff).label}`
        : place.priceText;
    const text = `${place.name}\n${place.address}, ${place.area}\n${price}\n${shareUrlFor(place)}`;
    trackEvent("Delade parkering");
    if (navigator.share) {
      try {
        await navigator.share({ title: place.name, text });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    showNotice("Parkeringsinformationen kopierades");
  };

  // Delad parkering via URL (?spot=<id>&lat=..&lng=..&title=..). Id:t pekar ut exakt
  // plats när datan finns, koordinaterna är reserv så att länken alltid fungerar.
  const [sharedSpot] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const spot = params.get("spot") || undefined;
      const latParam = params.get("lat");
      const lngParam = params.get("lng");
      const lat = Number(latParam);
      const lng = Number(lngParam);
      // Utan parametrar blir Number(null) = 0, vilket såg ut som en delad plats i
      // nollpunkten i Atlanten. Koordinater kräver därför att båda parametrarna finns.
      const hasCoords = latParam !== null && lngParam !== null
        && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
      if (!spot && !hasCoords) return null;
      return { spot, lat, lng, hasCoords, title: params.get("title")?.trim() || "Delad parkering" };
    } catch {
      return null;
    }
  });
  // En delad plats läggs till som en vanlig plats i kartan och listan i stället för att
  // dyka upp som ett öppet kort. Användaren väljer själv när platsen ska öppnas, parkeras
  // på eller delas vidare med dela-knappen.
  const sharedAddedRef = useRef(false);
  useEffect(() => {
    if (!sharedSpot || sharedAddedRef.current || !mapReady) return;
    const byId = sharedSpot.spot ? allParking.find((place) => place.id === sharedSpot.spot) : undefined;
    // Id utan koordinater som ännu inte finns i datan: vänta på fler dataladdningar.
    if (!byId && !sharedSpot.hasCoords) return;
    sharedAddedRef.current = true;
    trackEvent("Öppnade delad länk", { kanda: Boolean(byId) });
    if (byId) {
      setAllParking((current) => current.some((place) => place.id === byId.id) ? current : [...current, byId]);
      showNotice(`Delad parkering finns i listan: ${byId.name}`);
    } else {
      const place: ParkingPlace = {
        id: sharedSpot.spot ?? `shared-${sharedSpot.lat.toFixed(5)}-${sharedSpot.lng.toFixed(5)}`,
        name: sharedSpot.title,
        address: `${sharedSpot.lat.toFixed(5)}, ${sharedSpot.lng.toFixed(5)}`,
        area: "Stockholm",
        lat: sharedSpot.lat,
        lng: sharedSpot.lng,
        kind: "surface",
        tariff: null,
        free: false,
        priceText: "Delad plats",
        note: "Platsen delades via länk. Kontrollera skyltningen på plats.",
        source: "local",
      };
      setAllParking((current) => current.some((item) => item.id === place.id) ? current : [...current, place]);
      showNotice(`Delad parkering tillagd i kartan och listan: ${place.name}`);
    }
    try {
      window.history.replaceState(null, "", window.location.pathname);
    } catch {
      // Historik saknas – lämna URL:en orörd.
    }
  }, [allParking, mapReady, sharedSpot, showNotice]);

  // Delade platser och kartpunkter har bara koordinater som adress – visa namnet först
  // så att platsen går att känna igen även i bilkortet.
  const coordOnlyAddress = selectedParking ? /^[-\d.]+,\s*[-\d.]+$/.test(selectedParking.address) : false;
  const parkedCarCandidate = selectedParking
    ? {
      lat: selectedParking.lat,
      lng: selectedParking.lng,
      address: coordOnlyAddress
        ? `${selectedParking.name} · ${selectedParking.address}`
        : `${selectedParking.address}, ${selectedParking.area}`,
      source: "parking" as const,
    }
    : userPosition
      ? { lat: userPosition[0], lng: userPosition[1], address: "Din GPS-position", source: "gps" as const }
      : clickedPosition
        ? { lat: clickedPosition[0], lng: clickedPosition[1], address: clickedAddress || "Vald kartposition", source: "map" as const }
        : searchPosition
          ? { lat: searchPosition[0], lng: searchPosition[1], address: areaScope?.label || "Sökt position", source: "search" as const }
          : { lat: viewCenter[0], lng: viewCenter[1], address: "Kartans mittpunkt", source: "map" as const };

  const openParkedCar = (edit = !parkedCar) => {
    setParkedCarNote(parkedCar?.note ?? "");
    setParkedCarSpot(parkedCar?.spot ?? "");
    setParkedCarEditing(edit);
    setParkedCarOpen(true);
  };

  // Taxan på den plats som sparas: den valda parkeringen om det finns en, annars
  // taxekartan/gatumarkeringarna vid positionen. Snapshoten gör att nedräkningen
  // fungerar även efter att data hämtats på nytt eller telefonen varit offline.
  const parkedCarCandidateTariff = useMemo(() => {
    if (parkedCarCandidate.source === "parking" && selectedParking) {
      return isTariffId(selectedParking.tariff) ? selectedParking.tariff : null;
    }
    return tariffAtPosition([parkedCarCandidate.lat, parkedCarCandidate.lng])?.tariff ?? null;
  }, [parkedCarCandidate.lat, parkedCarCandidate.lng, parkedCarCandidate.source, selectedParking]);

  const parkedCarCandidateLabel = useMemo(() => {
    if (parkedCarCandidateTariff === null) return null;
    if (parkedCarCandidate.source === "parking" && selectedParking) return `Taxa ${parkedCarCandidateTariff} enligt kartan`;
    const point = tariffAtPosition([parkedCarCandidate.lat, parkedCarCandidate.lng]);
    return point?.street ? `Taxa ${parkedCarCandidateTariff} · ${point.street}` : `Taxa ${parkedCarCandidateTariff} enligt taxekartan`;
  }, [parkedCarCandidate.lat, parkedCarCandidate.lng, parkedCarCandidate.source, parkedCarCandidateTariff, selectedParking]);

  // P-hus har ofta en fast avgift i stället för taxa 1–5. Den siffran ska följa med
  // till bilkortet, annars står det "Taxa ej karterad" trots att priset syns i listan.
  const parkedCarCandidatePriceLabel = useMemo(() => {
    if (parkedCarCandidate.source === "parking" && selectedParking) {
      return selectedParking.free ? "Gratis" : placeTariffLabel(selectedParking);
    }
    return parkedCarCandidateTariff !== null ? `Taxa ${parkedCarCandidateTariff}` : null;
  }, [parkedCarCandidate.source, parkedCarCandidateTariff, selectedParking]);

  const quickParkAtPosition = (position: LatLng) => {
    const savedAt = Date.now();
    const point = tariffAtPosition(position);
    const tariff = point?.tariff ?? null;
    const tariffLabel = tariff !== null
      ? (point?.street ? `Taxa ${tariff} · ${point.street}` : `Taxa ${tariff} enligt taxekartan`)
      : null;
    const priceLabel = tariff !== null ? `Taxa ${tariff}` : null;
    const warning = findServiceWarningNear(displayParking, position[0], position[1], new Date(savedAt), SERVICE_WARNING_HOURS);
    setParkedCar({
      lat: position[0],
      lng: position[1],
      address: point?.street || "Din GPS-position",
      source: "gps",
      savedAt,
      note: "",
      spot: "",
      tariff,
      tariffLabel,
      priceLabel,
      reminder: parkedCar?.reminder ?? false,
      reminderLead: reminderLeadOf(parkedCar),
      reg: vehicleReg || null,
    });
    setParkedCarEditing(false);
    trackEvent("Bilens plats sparad", { kalla: "gps-quick" });
    const savedMessage = tariff
      ? `Bilens plats sparades · ${getCurrentPrice(tariff).label}`
      : "Bilens plats sparades";
    showNotice(warning
      ? `${savedMessage} · Servicetid ${formatServiceOccurrence(warning.occurrence, new Date(savedAt))}: ${warning.place.address}`
      : savedMessage);
  };

  const saveParkedCar = () => {
    const savedAt = Date.now();
    const candidateWarning = findServiceWarningNear(
      displayParking,
      parkedCarCandidate.lat,
      parkedCarCandidate.lng,
      new Date(savedAt),
      SERVICE_WARNING_HOURS,
    );
    setParkedCar({
      ...parkedCarCandidate,
      savedAt,
      note: parkedCarNote.trim(),
      spot: parkedCarSpot.trim(),
      tariff: parkedCarCandidateTariff,
      tariffLabel: parkedCarCandidateLabel,
      priceLabel: parkedCarCandidatePriceLabel,
      // Påminnelsevalet följer med mellan parkeringar – den som vill ha påminnelse vill ha det varje gång.
      reminder: parkedCar?.reminder ?? false,
      reminderLead: reminderLeadOf(parkedCar),
      reg: vehicleReg || null,
    });
    setParkedCarEditing(false);
    trackEvent("Bilens plats sparad", { kalla: parkedCarCandidate.source });
    const savedMessage = parkedCarCandidateTariff
      ? `Bilens plats sparades · ${getCurrentPrice(parkedCarCandidateTariff).label}`
      : "Bilens plats sparades";
    showNotice(candidateWarning
      ? `${savedMessage} · Servicetid ${formatServiceOccurrence(candidateWarning.occurrence, new Date(savedAt))}: ${candidateWarning.place.address}`
      : savedMessage);
  };

  const toggleParkingReminder = () => {
    if (!parkedCar) return;
    const next = !parkedCar.reminder;
    setParkedCar({ ...parkedCar, reminder: next, reminderLead: reminderLeadOf(parkedCar) });
    if (!next) {
      showNotice("Påminnelsen är avstängd");
      return;
    }
    // Behörigheten frågas bara om när påminnelsen faktiskt slås på: webbläsarnotis på
    // webben, riktig systemnotis i den inbyggda appen.
    void requestNotificationPermission();
    showNotice(`Påminnelse på · ${reminderLeadOf(parkedCar)} min innan avgiften ändras eller servicetiden börjar`);
  };

  const startDiscTimer = () => {
    if (!selectedParking) return;
    setDiscTimer({
      endsAt: Date.now() + discMinutes * 60_000,
      minutes: discMinutes,
      placeId: selectedParking.id,
      placeName: selectedParking.name,
    });
    discWarnedRef.current = null;
    discFiredRef.current = null;
    trackEvent("P-skiva startad", { minuter: discMinutes });
    // Behörigheten frågas bara om när påminnelsen faktiskt slås på: webbläsarnotis på
    // webben, riktig systemnotis i den inbyggda appen.
    void requestNotificationPermission();
    showNotice(`P-skiva startad · ${formatDuration(discMinutes * 60_000)} – du får en notis när tiden går ut`);
  };

  const cancelDiscTimer = () => {
    setDiscTimer(null);
    // Ingen nedräkning kvar att visa – fäll ihop rutan igen så att kortet blir kompakt.
    setDiscOpen(false);
    showNotice("P-skivan avbröts");
  };

  // Stänger av eller slår på P-skivan. Avstängd betyder att blocket med maxtid och timer
  // försvinner från alla platskort och att en pågående nedräkning tas bort, så att inga
  // P-skivepåminnelser kommer.
  const setDiscTimerEnabled = (enabled: boolean) => {
    setDiscEnabled(enabled);
    localStorage.setItem(DISC_ENABLED_STORAGE_KEY, enabled ? "true" : "false");
    if (enabled) {
      // Tillbaka till den kompakta knappen, inte en utfälld ruta.
      setDiscOpen(false);
      showNotice("P-skiva påslagen – P-skiveknappen visas på platskorten");
      return;
    }
    if (discTimer) setDiscTimer(null);
    trackEvent("P-skiva avstängd");
    // Ett misstryck ska gå att ångra direkt, annars ligger inställningen kvar under Bil.
    showNotice("P-skiva avstängd – slå på igen under Bil", {
      label: "Ångra",
      run: () => setDiscTimerEnabled(true),
    });
  };

  // P-skiva: varna 10 min innan och notifiera när tiden går ut. Appen måste vara öppen.
  useEffect(() => {
    if (!discTimer) return;
    const msLeft = discTimer.endsAt - clock;
    if (msLeft <= 0) {
      if (discFiredRef.current === discTimer.endsAt) return;
      discFiredRef.current = discTimer.endsAt;
      notifyParkedCar(`P-skivan har gått ut (${discTimer.placeName}). Flytta bilen.`, "parksthlm-disc");
      return;
    }
    if (msLeft <= DISC_WARN_MINUTES * 60_000 && discWarnedRef.current !== discTimer.endsAt) {
      discWarnedRef.current = discTimer.endsAt;
      notifyParkedCar(`${DISC_WARN_MINUTES} min kvar på P-skivan (${discTimer.placeName}).`, "parksthlm-disc-warn");
    }
  }, [clock, discTimer, notifyParkedCar]);

  const setReminderLead = (lead: ReminderLeadMinutes) => {
    if (!parkedCar) return;
    setParkedCar({ ...parkedCar, reminder: true, reminderLead: lead });
    parkingReminderFiredRef.current = null;
    serviceReminderFiredRef.current = null;
    showNotice(`Påminnelse ${lead} min innan avgiften ändras eller servicetiden börjar`);
  };

  const parkedCarAsPlace = parkedCar ? {
    id: "saved-parked-car",
    name: "Min parkerade bil",
    address: parkedCar.address,
    area: "Stockholm",
    lat: parkedCar.lat,
    lng: parkedCar.lng,
    kind: "surface" as const,
    tariff: null,
    free: false,
    priceText: "Sparad position",
    note: parkedCar.note || "Din sparade parkeringsposition.",
    source: "local" as const,
  } satisfies ParkingPlace : null;

  const returnToParkedCar = () => {
    if (!parkedCar) return;
    setParkedCarOpen(false);
    setPanelOpen(false);
    setSelectedParking(null);
    setSelectedZone(null);
    setClickedPosition(null);
    mapRef.current?.flyTo({ center: toLngLat([parkedCar.lat, parkedCar.lng]), zoom: 17, duration: 800 });
  };

  const saveVehicleProfile = () => {
    const reg = normalizeReg(vehicleRegDraft);
    setVehicleProfile(vehicleProfileDraft);
    localStorage.setItem(VEHICLE_PROFILE_STORAGE_KEY, JSON.stringify(vehicleProfileDraft));
    setVehicleReg(reg);
    localStorage.setItem(VEHICLE_REG_STORAGE_KEY, JSON.stringify(reg));
    selectCategory(VEHICLE_PROFILES[vehicleProfileDraft].filter);
    setVehicleProfileOpen(false);
    showNotice(`${VEHICLE_PROFILES[vehicleProfileDraft].label} sparad${reg ? ` · ${reg}` : ""} – relevant filter är aktivt`);
  };

  // Stänger det översta öppna lagret (modal, kort eller körläge) i den ordning användaren
  // förväntar sig – samma sak som att trycka på stäng-knappen. Returnerar true om något
  // faktiskt stängdes, vilket Android-knappen Tillbaka behöver veta.
  const closeTopLayer = useCallback(() => {
    if (navTarget) { setNavTarget(null); return true; }
    if (offlineDialogOpen) { setOfflineDialogOpen(false); return true; }
    if (pwaInstallOpen) { dismissPwaInstall(); return true; }
    if (vehicleProfileOpen) { setVehicleProfileOpen(false); return true; }
    if (parkedCarOpen) { setParkedCarOpen(false); return true; }
    if (favoritesOpen) { setFavoritesOpen(false); return true; }
    if (infoOpen) { setInfoOpen(false); return true; }
    if (selectedParking) { setSelectedParking(null); return true; }
    if (clickedPosition) { setClickedPosition(null); return true; }
    if (selectedZone) { setSelectedZone(null); return true; }
    if (routeInfo) { clearRoute(); return true; }
    return false;
  }, [
    clearRoute,
    clickedPosition,
    dismissPwaInstall,
    favoritesOpen,
    infoOpen,
    navTarget,
    offlineDialogOpen,
    parkedCarOpen,
    pwaInstallOpen,
    routeInfo,
    selectedParking,
    selectedZone,
    vehicleProfileOpen,
  ]);

  // Android har en systemknapp för Tillbaka i stället för Escape. Den stänger samma lager;
  // är inget öppet minimeras appen så att kartan finns kvar när du kommer tillbaka.
  useEffect(() => {
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void registerAndroidBackButton(closeTopLayer).then((remove) => {
      if (cancelled) remove();
      else cleanup = remove;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [closeTopLayer]);

  // Escape stänger det översta öppna lagret – samma funktion som Android-knappen använder.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeTopLayer();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeTopLayer]);

  // Flytta in fokus i dialogen när den öppnas och tillbaka till knappen som öppnade den.
  const anyDialogOpen = favoritesOpen || parkedCarOpen || vehicleProfileOpen || infoOpen || offlineDialogOpen || pwaInstallOpen;
  useEffect(() => {
    if (!anyDialogOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
      const dialog = dialogs[dialogs.length - 1];
      const target = dialog?.querySelector<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])');
      (target ?? dialog)?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      previousFocus?.focus();
    };
  }, [anyDialogOpen]);

  // Prisbilden just nu är gemensam för hela listan – räkna den en gång per sortering.
  const priceNowByTariff = useMemo(() => {
    const now = wallNow;
    const amounts = new Map<TariffId, number>();
    ([1, 2, 3, 4, 5] as TariffId[]).forEach((tariffId) => amounts.set(tariffId, getCurrentPrice(tariffId, now).amount));
    return amounts;
  }, [resultSort, wallNow]);

  const sortOptions = evActive ? EV_RESULT_SORTS : RESULT_SORTS;

  useEffect(() => {
    if (!evActive && resultSort === "power") setResultSort("distance");
  }, [evActive, resultSort]);

  const sortedResults = useMemo(() => {
    // Reserverade platser (handikapp, MC, "reserverad") är verkliga men är
    // sällan det användaren söker – de får sist i toppen, aldrig bort.
    // Ett kort som bara beskriver reserverade platser (handikapp, MC) är inte
    // det någon söker först – men det döljs aldrig. Sammanslagna kort med allmän
    // parkering räknas som vanliga platser.
    const specialOf = (place: ParkingPlace) => (isReservedOnlyPlace(place) ? 1 : 0);
    // Kort utan verifierbar plats (bara ort som adress, föreningars garage) får
    // inte toppa ett filter – de sorteras sist i stället för att tas bort.
    const demoteUnverifiable = activeFilters.some((filter) => filter === "free" || filter === "ev");
    const junkOf = (place: ParkingPlace) => (demoteUnverifiable && isUnverifiableTopPlace(place) ? 1 : 0);
    // Avståndssortering måste faktiskt sortera på avstånd stigande – även när
    // sökningen rangordnade träffarna efter relevans (Holländargatan:20,200,50 …).
    // Vid en fritextsökning slår dock träffsäkerheten först: "Parkering
    // Stockholm" ska toppas av riktiga parkeringshus och gator, inte av de
    // reserverade platser som råkar ligga närmast kartans mitt.
    // En träffsäker sökning ("Holländargatan", "Parkaden", "Slussen") ska vara
    // strikt stigande på det avstånd som står på kortet. Generiska fraser
    // ("Parkering Stockholm") och ren bläddring utan sökning rangordas i stället
    // så att allmän platser kommer före reserverade – de senare syns fortfarande.
    const trimmedQuery = searchText.trim();
    const specificSearch = trimmedQuery.length > 2 && !isGenericSearchPhrase(trimmedQuery)
      && searchMatches.some((match) => searchRelevance(match.place, trimmedQuery) <= 2);
    if (resultSort === "distance") {
      if (specificSearch) {
        return [...searchMatches].sort((first, second) => junkOf(first.place) - junkOf(second.place) || first.distance - second.distance);
      }
      // Nära först: en sökning på "Garage Vasastaden" ska börja vid garaget
      // 430 m bort, inte vid en plats 20 m bort som bara råkar ligga inom
      // radien. Textträffen avgör bara mellan platser på samma avstånd, och
      // reserverade platser hamnar sist.
      return [...searchMatches].sort((first, second) => junkOf(first.place) - junkOf(second.place)
        || first.distance - second.distance
        || (trimmedQuery ? searchRelevance(first.place, trimmedQuery) - searchRelevance(second.place, trimmedQuery) : 0)
        || specialOf(first.place) - specialOf(second.place));
    }
    if (resultSort === "power") {
      return [...searchMatches].sort((first, second) => junkOf(first.place) - junkOf(second.place) || evMaxPower(second.place) - evMaxPower(first.place) || first.distance - second.distance);
    }
    const amountOf = (place: ParkingPlace) => {
      const own = hourlyAmountOf(place);
      if (own !== null) return own;
      // Okarterad taxa och garage utan eget pris sorteras sist – aldrig överst som "0 kr".
      return isTariffId(place.tariff) ? priceNowByTariff.get(place.tariff)! : Number.POSITIVE_INFINITY;
    };
    const sorted = [...searchMatches];
    if (resultSort === "price") {
      sorted.sort((first, second) => amountOf(first.place) - amountOf(second.place) || first.distance - second.distance);
    } else {
      // Gratis-frihet först, men reserverade specialplatser (handikapp, MC,
      // reserverad) rankas efter allmän platser i samma avstånd – de döljs
      // aldrig, bara sist i toppen.
      sorted.sort((first, second) => junkOf(first.place) - junkOf(second.place)
        || (isFreeNow(second.place, priceNowByTariff) ? 1 : 0) - (isFreeNow(first.place, priceNowByTariff) ? 1 : 0)
        || specialOf(first.place) - specialOf(second.place)
        || first.distance - second.distance);
    }
    return sorted;
  }, [activeFilters, priceNowByTariff, resultSort, searchText, searchMatches]);

  // Ett gatnamn med samma prisuppgift förekommer på flera snuttar av gatan.
  // Korten blir ordgrant lika och uppfattas som dubbletter, även om det är
  // verkliga sträckor – slå ihop dem till ett kort som räknar sträckorna och
  // visar det närmaste avståndet. Inget försvinner: kartan ritar fortfarande
  // alla punkter och rubriken räknar platser, inte kort.
  const displayResults = useMemo(() => {
    const signatureOf = (place: ParkingPlace) => {
      const copy = placeListCopy(place);
      // Skiftläge ignoreras i signaturen; samma namn men olika typ (yta/gata) hålls isär i isSameSpot.
      return `${copy.heading.toLowerCase()}\u0000${copy.detail.toLowerCase()}\u0000${place.free ? "free" : place.tariff ?? normalize(place.priceText).slice(0, 24)}\u0000${place.kind}`;
    };
    const positions = new Map<string, number>();
    const grouped: typeof sortedResults = [];
    // Nära en vald plats eller en textsökning: samma plats från två källor (\"Sotingeplan\")
    // visas som ett kort. \"Spånga torg\" (yta) och \"Spånga Torg\" (gata) är två kort. Den övergripande listan
    // (Alla / Gratis) rörs inte, så att dess antal står kvar.
    const sameSpotRows = (limitToArea && areaScope) || searchText.trim()
      ? mergeSameSpotMatches(sortedResults)
      : sortedResults;
    sameSpotRows.forEach((match) => {
      const key = signatureOf(match.place);
      const at = positions.get(key);
      if (at != null) {
        const existing = grouped[at];
        grouped[at] = { ...existing, place: { ...existing.place, sections: (existing.place.sections ?? 1) + 1 } };
        return;
      }
      positions.set(key, grouped.length);
      grouped.push(match);
    });
    return grouped;
  }, [areaScope, limitToArea, searchText, sortedResults]);

  // Träffarnas sort sägs även i listan, inte bara i en notis som hinner försvinna:
  // Robin saknade "Träffarna är laddplatser" över huvud taget i den levande vyn.
  // Räknat över SAMMA mängd som rubriken ("N platser") – en delmängd eller ett
  // annat urval gav "23 platser" med "7 laddplatser och5 andra platser" (=12)
  // på samma skärm, och siffror som motsäger varandra får aldrig synas tillsammans.
  const searchKindCaveat = useMemo(() => {
    if (!searchText.trim()) return "";
    return hitKindHint(displayResults.map((match) => match.place)).replace(/^\.\s*/, "");
  }, [displayResults, searchText]);

  // Flera stadsgarage har samma besökstaxa, vilket ser ut som en kopierad siffra.
  // Beloppen finns per anläggning i Stockholms stads taxelista – det sägs ut i
  // listan i stället för att sänka priser som har en grund.
  const sharedRateNote = useMemo(() => {
    if (!garageActive) return "";
    const counts = new Map<string, number>();
    displayResults.forEach(({ place }) => {
      const amount = (place.priceText ?? "").match(/^\d+(,\d+)? kr\/tim$/)?.[0];
      if (!amount || (!place.rateSource && place.source !== "api")) return;
      counts.set(amount, (counts.get(amount) ?? 0) + 1);
    });
    const top = [...counts.entries()].filter(([, size]) => size >= 2).sort((first, second) => second[1] - first[1]).slice(0, 2);
    if (top.length === 0) return "";
    const described = top.map(([amount, size]) => `${size} garage har ${amount}`).join(" och ");
    return `${described} – beloppen kommer från Stockholms stads taxelista, per anläggning.`;
  }, [displayResults, garageActive]);

  // Kort som bara har orten som adress kan inte sorteras efter plats. När *inga*
  // träffar har en adress i källan sägs det öppet i stället för att låta dem
  // toppa listan. Budskapet står i listan, inte i en toast – en toast kan förlora
  // mot nästa (t.ex. meddelandet om att allt inte kunde hämtas) och försvinner
  // efter några sekunder, medan förbehållet gäller så länge listan visas.
  const unverifiableTop = useMemo(() => {
    if (!freeActive && !evActive) return 0;
    const visible = displayResults.slice(0, 6);
    if (visible.length === 0) return 0;
    return visible.every((match) => isUnverifiableTopPlace(match.place)) ? displayResults.length : 0;
  }, [displayResults, evActive, freeActive]);

  const resultKey = `${activeFilters.join("+") || "all"}|${selectedArea}|${searchText}|${limitToArea ? areaScope?.label ?? "" : ""}|${serviceTonightOnly ? "service" : "all"}|${residentDistrict}|${evMinPower}|${evConnector}|${resultSort}`;
  const resultLimit = resultWindow.key === resultKey ? resultWindow.limit : RESULTS_PAGE_SIZE;
  const visibleResults = displayResults.slice(0, resultLimit);
  void langTick; // render om språket bytes (knappens flagga och datumlokalen)
  const currentLang = getLang();
  const hiddenResultCount = displayResults.length - visibleResults.length;
  // "Alla" är valt bara när varken filter, sökning, område eller kvällstjänst
  // är aktiv – annars är listan något helt annat än "alla parkeringar".
  const isAllView = activeFilters.length === 0 && !query.trim() && !queryFilter.trim()
    && selectedArea === "all" && !serviceTonightOnly && !residentActive && !limitToArea;
  const sortNote = resultSort === "price" ? " · sorterat: billigast"
    : resultSort === "free" ? " · sorterat: gratis just nu"
    : resultSort === "power" ? " · sorterat: starkast" : "";

  return (
    <main className={`app-shell ${online ? "is-online" : "is-offline"}`}>
      <IntroVideo />
      <div ref={mapNodeRef} className="map-canvas" aria-label="Karta över parkeringsplatser och taxeområden i Stockholm" />
      {mapUnsupported ? (
        <p className="map-unsupported">Webbläsaren saknar WebGL2 – kartan kan inte ritas. Parkeringlistan, taxorna och kalkylatorn fungerar som vanligt.</p>
      ) : null}
      <div className="map-legend" aria-label="Teckenförklaring för markörerna">
        {MAP_LEGEND.map((item) => (
          <span key={item.letter}>
            <i className="legend-dot" style={{ "--marker-color": item.color } as React.CSSProperties}>{item.letter}</i>
            {item.label}
          </span>
        ))}
      </div>

      <section className={`map-panel ${panelOpen ? "panel-open" : ""} ${searchFocused ? "search-active" : ""} ${panelCollapsed ? "is-collapsed" : ""}`} aria-label="Parkeringssökning">
        <header className="brand-row">
          <button className="mobile-menu" type="button" onClick={() => setPanelOpen((open) => !open)} aria-label="Öppna meny">
            {panelOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <button className="brand" type="button" onClick={() => mapRef.current?.flyTo({ center: toLngLat(STOCKHOLM_CENTER), zoom: 13, duration: 1000 })}>
            <span className="brand-mark"><img src={`${import.meta.env.BASE_URL}icon-96.png`} alt="" width={40} height={40} /></span>
            <span><strong>ParkiSthlm</strong><small>Taxa, plats, klart.</small></span>
          </button>
          <button className={`connection ${online ? "online" : "offline"}`} type="button" onClick={() => !online && showNotice("Offline: lokala taxor, GPS och sparade parkeringar fungerar") }>
            {online ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span>{online ? "Live" : "Offline"}</span>
          </button>
          <button className="theme-toggle lang-toggle" type="button" onClick={() => setLang(currentLang === "en" ? "sv" : "en")} aria-label={currentLang === "en" ? "Byt till svenska" : "Switch to English"} translate="no">
            <span className="lang-flag">{currentLang === "en" ? <FlagSE /> : <FlagGB />}</span>
            {currentLang === "en" ? "SV" : "EN"}
          </button>
          <button className="theme-toggle" type="button" onClick={() => setDarkMode(!darkMode)} aria-label="Växla tema">
            {darkMode ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </header>

        <form className="search-box" onSubmit={handleSearch}>
          <Search size={21} aria-hidden="true" />
          <input
            value={query}
            onFocus={() => setSearchFocused(true)}
            onChange={(event) => {
              // Ett svar på den gamla söktermen får inte fylla listan igen.
              geocodeRequestRef.current += 1;
              setSearching(false);
              setQuery(event.target.value);
              setQueryFilter(event.target.value);
              setSearchLocations([]);
              // En ny sökning får inte behålla den gamla sökplatsen (t.ex. Älta)
              // som markör och avståndsreferens – ankaret sätts om av textträffarna
              // eller adressförslagen för den nya termen, så kartan aldrig visar
              // en annan plats än den som söks.
              setSearchPosition(null);
              setDistanceFromHit(false);
            }}
            placeholder="Sök adress, gata, område eller taxa"
            aria-label="Sök efter adress, område eller parkering"
          />
          {(query || searchFocused) && (
            <button type="button" className="clear-search" onClick={() => {
              setQuery("");
              setQueryFilter("");
              setSearchLocations([]);
              setSearchFocused(false);
              setSearchPosition(null);
              setDistanceFromHit(false);
              setLimitToArea(false);
              setResultWindow({ key: "", limit: RESULTS_PAGE_SIZE });
            }} aria-label="Rensa sökning">
              <X size={17} />
            </button>
          )}
          <button className="search-submit" type="submit" aria-label="Sök" disabled={searching}>
            {searching ? <RefreshCw className="spin" size={18} /> : <Navigation size={18} />}
          </button>
        </form>

        <div className="quick-filters" aria-label="Snabbfilter">
          <button className={isAllView ? "active" : ""} aria-pressed={isAllView} onClick={() => selectCategory("all")} type="button">Alla</button>
          <button className={garageActive ? "active" : ""} aria-pressed={garageActive} onClick={() => toggleFilter("garage")} type="button"><Warehouse size={15} /> Garage</button>
          <button className={streetActive ? "active" : ""} aria-pressed={streetActive} onClick={() => toggleFilter("street")} type="button"><Route size={15} /> Gata</button>
          <button className={freeActive ? "active" : ""} aria-pressed={freeActive} onClick={() => toggleFilter("free")} type="button">Gratis</button>
          <button className={disabledActive ? "active" : ""} aria-pressed={disabledActive} onClick={() => toggleFilter("disabled")} type="button">Handikapp</button>
          <button className={evActive ? "active" : ""} aria-pressed={evActive} onClick={() => toggleFilter("ev")} type="button">Elbil</button>
          <button className={mcActive ? "active" : ""} aria-pressed={mcActive} onClick={() => toggleFilter("mc")} type="button"><Bike size={15} /> MC</button>
          <button className={residentActive ? "active" : ""} aria-pressed={residentActive} onClick={() => toggleFilter("resident")} type="button">Boende</button>
          <button className={serviceTonightOnly ? "active" : ""} onClick={() => { setServiceTonightOnly((active) => !active); setPanelOpen(true); }} type="button" aria-pressed={serviceTonightOnly}><Clock3 size={15} /> Städnatt</button>
          <button className="filter-button" onClick={() => setFiltersOpen((open) => !open)} type="button" aria-expanded={filtersOpen}>
            <SlidersHorizontal size={15} /> Taxor <ChevronDown size={14} />
          </button>
        </div>

        <AnimatePresence initial={false}>
          {filtersOpen && (
            <motion.div
              className={taxorDetails ? "tariff-filter" : "tariff-filter compact"}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25 }}
            >
              <div className="filter-heading"><span>Välj taxeområde</span><small>Pris just nu</small></div>
              <div className="tariff-grid">
                {([1, 2, 3, 4, 5] as TariffId[]).map((tariff) => {
                  const current = getCurrentPrice(tariff);
                  return (
                    <button
                      key={tariff}
                      type="button"
                      className={activeFilters.includes(tariff) ? "active" : ""}
                      aria-pressed={activeFilters.includes(tariff)}
                      onClick={() => toggleFilter(tariff)}
                      style={{ "--tariff-color": TARIFFS[tariff].color } as React.CSSProperties}
                    >
                      <span className="tariff-number">{tariff}</span>
                      <span><strong>Taxa {tariff}</strong><small>{current.amount === 0 ? "Gratis nu" : `${current.amount} kr/tim`}</small></span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="taxor-details-toggle"
                aria-expanded={taxorDetails}
                aria-label="Tid och område för kalkylen"
                onClick={() => setTaxorDetails((open) => !open)}
              >
                <SlidersHorizontal size={14} /> <span>{taxorDetails ? "Färre val" : "Tid och område"}</span>
                {taxorDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              <label className="area-filter">
                <span>Område</span>
                <select value={selectedArea} onChange={(event) => setSelectedArea(event.target.value)} aria-label="Filtrera parkering efter område">
                  <option value="all">Alla områden</option>
                  {parkingAreas.map((area) => <option key={area} value={area}>{area}</option>)}
                </select>
              </label>
              <button type="button" className={`street-toggle ${streetActive ? "active" : ""}`} aria-pressed={streetActive} onClick={() => toggleFilter("street")}>
                <Route size={16} /> Visa endast gatuparkering
              </button>
              {residentActive && residentDistricts.length > 0 ? (
                <div className="resident-filter">
                  <label>
                    <span>Boendeområde</span>
                    <select value={residentDistrict} onChange={(event) => setResidentDistrict(event.target.value)} aria-label="Välj boendeområde">
                      <option value="all">Alla boendeområden</option>
                      {residentDistricts.map((district) => (
                        <option key={district} value={district}>{district}</option>
                      ))}
                    </select>
                  </label>
                  <small>Områdena kommer från stadsdelsnamnen i föreskrifterna. Boendetaxan visas per plats eftersom den kan skilja sig mellan taxor.</small>
                </div>
              ) : null}
              <div className="fee-calculator" aria-label="P-avgiftskalkylator">
                <div className="filter-heading"><span>P-avgiftskalkylator</span><small>Exakt timpris</small></div>
                <div className="calculator-inputs">
                  <label><span>Från</span><input type="text" inputMode="numeric" placeholder="2026-12-20 16:00" value={calcStartInput.replace("T", " ")} onChange={(event) => setCalcStartInput(event.target.value.trim().replace(" ", "T"))} aria-label="Beräkna från" /></label>
                  <label><span>Till</span><input type="text" inputMode="numeric" placeholder="2026-12-20 19:00" value={calcEndInput.replace("T", " ")} onChange={(event) => setCalcEndInput(event.target.value.trim().replace(" ", "T"))} aria-label="Beräkna till" /></label>
                </div>
                <div className="calculator-summary">
                  <label className="calc-tariff"><span>Taxa</span>
                    <select value={calcTariff} onChange={(event) => setCalcTariff(Number(event.target.value) as TariffId)} aria-label="Välj taxa för kalkylatorn">
                      {([1, 2, 3, 4, 5] as TariffId[]).map((tariff) => (
                        <option key={tariff} value={tariff}>Taxa {tariff}</option>
                      ))}
                    </select>
                  </label>
                {/* Samma dag: datumet skrivs en gång – raden får plats med svaret. */}
                <p className="calculator-range" aria-label="Beräkningsperiod">{calcStartInput.slice(0, 10) === calcEndInput.slice(0, 10)
                  ? `${calcStartInput.slice(0, 10)} ${calcStartInput.slice(11, 16)}–${calcEndInput.slice(11, 16)}`
                  : `${calcStartInput.slice(0, 10)} ${calcStartInput.slice(11, 16)} – ${calcEndInput.slice(0, 10)} ${calcEndInput.slice(11, 16)}`}</p>
                {feeCalculation.error ? (
                  <p className="calculator-error">{feeCalculation.error}</p>
                ) : feeCalculation.calculation ? (
                  <p className="calculator-total">Beräknad avgift <strong>{formatFeeAmount(feeCalculation.calculation.total)}</strong></p>
                ) : null}
                </div>
                {feeCalculation.calculation && !feeCalculation.error ? (
                  <details className="calc-details">
                      <summary>Prisperioder</summary>
                    <ul className="calculator-segments">
                      {feeCalculation.calculation.segments.slice(0, 12).map((segment, index) => (
                        <li key={`${segment.start.getTime()}-${index}`}>
                          <span>{formatClock(segment.start)}–{formatClock(segment.end)}</span>
                          <strong>{segment.amount === 0 ? "Gratis" : `${segment.amount} kr/tim`}</strong>
                        </li>
                      ))}
                    </ul>
                    {feeCalculation.calculation.segments.length > 12 ? (
                      <small className="calculator-more">Dessutom {feeCalculation.calculation.segments.length - 12} prisperioder.</small>
                    ) : null}
                    {feeCalculation.calculation.capped ? (
                      <p className="calculator-error">Intervallet kapades till {MAX_FEE_CALCULATION_DAYS} dagar.</p>
                    ) : null}
                  </details>
                ) : null}
                <small className="calculator-note">Beräknas på taxans timpris i fem minuters steg. Betalningsappar kan avrunda uppåt och max tid kan vara kortare.</small>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <button type="button" className="list-toggle" onClick={() => setPanelOpen((open) => !open)} aria-expanded={panelOpen}>
          <ListFilter size={15} /> <span>{panelOpen ? "Dölj parkeringslistan" : "Visa parkeringslistan"}</span>
          {panelOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        <div className="panel-body">
          {searchFocused && !query ? (
            <div className="search-suggestions">
              <div className="suggestions-header">Snabbsökningar</div>
              <button type="button" onClick={() => { locateUser(); setSearchFocused(false); }} className="suggestion-item">
                <LocateFixed size={16} className="text-blue" />
                <span>Närmsta parkering utifrån GPS</span>
              </button>
              <button type="button" onClick={() => { selectCategory("free"); setSearchFocused(false); }} className="suggestion-item">
                <span className="dot free"></span>
                <span>Avgiftsfri parkering (Gratis)</span>
              </button>
              <button type="button" onClick={() => { selectCategory("garage"); setSearchFocused(false); }} className="suggestion-item">
                <Warehouse size={16} className="text-gray" />
                <span>Parkeringsgarage & P-hus</span>
              </button>
              <button type="button" onClick={() => { selectCategory("street"); setSearchFocused(false); }} className="suggestion-item">
                <Route size={16} className="text-gray" />
                <span>Gatu- & markparkering</span>
              </button>
              <button type="button" onClick={() => { selectCategory("disabled"); setSearchFocused(false); }} className="suggestion-item">
                <ParkingCircle size={16} className="text-blue" />
                <span>Handikapparkering</span>
              </button>
              <button type="button" onClick={() => { selectCategory("ev"); setSearchFocused(false); }} className="suggestion-item">
                <Zap size={16} className="text-blue" />
                <span>Laddplatser (elbil)</span>
              </button>
              <button type="button" onClick={() => { selectCategory("mc"); setSearchFocused(false); }} className="suggestion-item">
                <Bike size={16} className="text-gray" />
                <span>MC-parkering</span>
              </button>
              
              <div className="suggestions-header">Sök efter taxa</div>
              <div className="suggestion-tariff-grid">
                {([1, 2, 3, 4, 5] as TariffId[]).map((t) => (
                  <button key={t} type="button" onClick={() => { selectCategory(t, true); setSearchFocused(false); }} className="suggestion-tariff-btn" style={{ "--t-color": TARIFFS[t].color } as React.CSSProperties}>
                    <span className="tariff-badge">{t}</span>
                    <span>Taxa {t}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Adressförslagen (platser, landmärken, områden, adresser) visas
                  ovanför parkeringlistan – som Google Maps visar förslag och
                  resultat samtidigt. Tidigare dolde förslagen hela listan, så
                  en enda parkeringsträff saknade sin "1 plats"-rubrik och
                  listan försvann så fort adressregistret svarade. */}
              {searchLocations.length > 0 && (
                <div className="location-results">
                  <div className="results-heading"><span>Adresser i Stockholm</span><small>Välj plats</small></div>
                  {searchLocations.map((location, index) => (
                    <motion.button
                      key={`${location.lat}-${location.lng}`}
                      type="button"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.04 }}
                      onClick={() => chooseSearchLocation(location)}
                    >
                      <MapPin size={18} />
                      <span><strong>{location.name.split(",")[0]}</strong><small>{location.name.split(",").slice(1, 4).join(",")}</small></span>
                      <Navigation size={16} />
                    </motion.button>
                  ))}
                  <small className="osm-credit">Adressökning: OpenStreetMap Nominatim</small>
                </div>
              )}
            <div className="parking-results">
              {areaScope && limitToArea && (
                <section className="area-search-card" aria-label="Parkeringar i valt område">
                  <span className="area-search-icon"><MapPin size={18} /></span>
                  <span className="area-search-copy">
                    <strong>Parkeringar nära {areaScope.label}</strong>
                    <small>{Math.round(areaScope.radiusKm * 1000)} m radie · välj filter och hämta bara det du behöver</small>
                  </span>
                  <button type="button" onClick={() => void loadCurrentMapView()} disabled={areaLoading || !online}>
                    {areaLoading ? <RefreshCw className="spin" size={15} /> : <Search size={15} />}
                    {areaLoading ? "Hämtar" : "Hämta"}
                  </button>
                </section>
              )}
              <div className="results-heading">
                <span>{`${limitToArea && areaScope ? `${filterLabel} nära ${areaScope.label}` : searchText && activeFilters.length === 0 ? `Sökresultat: ${searchText}` : searchText ? `${filterLabel} · ${searchText}` : activeFilters.length === 1 && typeof activeFilters[0] === "number" ? filterLabel : `${filterLabel} i Stockholmsområdet`}${selectedArea !== "all" ? ` · ${selectedArea}` : ""}`}{sortNote ? <em className="sort-note">{sortNote}</em> : null}</span>
                <button type="button" onClick={() => void loadCurrentMapView()} disabled={areaLoading || !online} title="Hämta parkeringsdata i aktuell kartvy">
                  <RefreshCw size={14} className={areaLoading ? "spin" : ""} />
                  {/* Träffantalet skrivs före laddningstexten: en enda träff ska
                      alltid visa "1 plats", även medan data hämtas. */}
                  {displayResults.length === 1 ? "1 plats" : areaLoading || bootLoading || warmLoading ? "Hämtar" : `${displayResults.length} platser`}
                </button>
              </div>

              {evActive ? (
                <div className="ev-advanced" aria-label="Avancerat elbilfilter">
                  <label><span>Min effekt</span>
                    <select value={evMinPower} onChange={(event) => setEvMinPower(Number(event.target.value))} aria-label="Filtrera på minsta laddeffekt">
                      <option value={0}>Alla effekter</option>
                      <option value={11}>minst 11 kW</option>
                      <option value={22}>minst 22 kW</option>
                      <option value={50}>Snabbladdare, minst 50 kW</option>
                      <option value={150}>minst 150 kW</option>
                    </select>
                  </label>
                  <label><span>Kontakt</span>
                    <select value={evConnector} onChange={(event) => setEvConnector(event.target.value as EvConnectorFilter)} aria-label="Filtrera på laddkontakt">
                      <option value="all">Alla kontakter</option>
                      <option value="type2">Type 2</option>
                      <option value="ccs">CCS</option>
                      <option value="chademo">CHAdeMO</option>
                      <option value="tesla">Tesla</option>
                    </select>
                  </label>
                </div>
              ) : null}
              {evActive && (evMinPower > 0 || evConnector !== "all") ? (
                <p className="ev-advanced-note">Platser utan kontaktuppgifter visas inte när effekt eller kontakt är vald.</p>
              ) : null}
              <div className="results-sort" role="group" aria-label="Sortera parkeringslistan">
                {sortOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={resultSort === option.value ? "active" : ""}
                    aria-pressed={resultSort === option.value}
                    onClick={() => setResultSort(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="result-list">
                {sharedRateNote ? (
                  <p className="list-caveat list-note-info">{sharedRateNote}</p>
                ) : null}
                {searchPlan.partial ? (
                  <p className="list-caveat">{`Ingen plats matchar hela sökningen \"${searchText.trim()}\" – listan visar träffarna på \"${searchPlan.phrase}\".`}</p>
                ) : null}
                {searchKindCaveat ? <p className="list-caveat list-note-info">{searchKindCaveat}</p> : null}
                {unverifiableTop > 0 ? (
                  <p className="list-caveat">{`${unverifiableTop} platser matchar, men ingen av dem har en gatadress i källan – kontrollera platsen på stan.`}</p>
                ) : null}
                {visibleResults.map(({ place, distance }, index) => {
                  const copy = placeListCopy(place);
                  const freeNow = isFreeNow(place, priceNowByTariff);
                  const serviceOccurrence = serviceTonightByPlace?.get(place.id);
                  return (
                  <motion.button
                    type="button"
                    key={place.id}
                    className={`parking-result ${selectedParking?.id === place.id ? "selected" : ""}`}
                    data-kind={place.kind}
                    onClick={() => showParking(place)}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.22, delay: Math.min(index * 0.025, 0.18) }}
                  >
                    <span className="result-icon" style={{ "--place-color": placeColor(place) } as React.CSSProperties}>
                      {(place.evSpaces ?? 0) > 0 ? <Zap size={17} /> : (place.disabledSpaces ?? 0) > 0 ? <Accessibility size={17} /> : (place.mcSpaces ?? 0) > 0 ? <Bike size={17} /> : place.kind === "garage" ? <Building2 size={17} /> : <ParkingCircle size={19} />}
                    </span>
                    <span className="result-copy">
                      <strong>{copy.heading}</strong>
                      <small>{copy.detail}</small>
                      <span>
                        <b className={freeNow ? "free" : ""}>{place.free ? "Avgiftsfri" : freeNow ? freeNowLabel(place) : placeTariffLabel(place)}</b>
                        <i>{placeKindLabel(place)}{(place.sections ?? 1) > 1 ? ` · ${place.sections} sträckor` : ""}</i>
                        {serviceOccurrence ? <em className="service-warning">{formatServiceOccurrence(serviceOccurrence, wallNow)}</em> : null}
                      </span>
                    </span>
                    <span className="result-distance" title={`Avstånd ${distanceRefLabel}`}>{formatDistance(distance)}<Navigation size={14} /><small className="dist-ref">{distanceRefShort}</small></span>
                  </motion.button>
                  );
                })}
                {hiddenResultCount > 0 && !areaLoading && !bootLoading && !warmLoading && (
                  <button
                    type="button"
                    className="show-more-results"
                    onClick={() => setResultWindow({ key: resultKey, limit: resultLimit + RESULTS_PAGE_SIZE })}
                  >
                    <ChevronDown size={15} /> Visa fler · {visibleResults.length} av {displayResults.length}
                  </button>
                )}
                {visibleResults.length === 0 && (
                  <div className="empty-results">
                    <Search size={25} />
                    {/* Adressuppslaget pågår – då får listan inte påstå att inget matchar. */}
                    <strong>{searching ? "Söker…" : "Ingen parkering matchar"}</strong>
                    <span>{searching ? "Letar efter adressen eller området – en stund…" : serviceTonightOnly ? "Ingen tolkad servicetid börjar inom det närmaste dygnet i det här urvalet. Stäng av Städnatt för att se alla platser." : residentActive ? "Inga boendeplatser matchar det valda området. Välj ett annat boendeområde eller Alla boendeområden." : streetActive && evActive
                      ? "Gata betyder gatuparkering. Ingen reglerad gatuparkering har laddning i källan – välj Elbil för laddplatserna (ofta på parkeringsytor) eller Gata för gatuparkeringen."
                      : hasTariffFilter && (garageActive || evActive || freeActive) ? "Den kombinationen ger inga platser – stäng av taxan eller ett av de andra filtren." : "Prova en adress eller välj ett annat filter."}</span>
                  </div>
                )}
              </div>
            </div>
            </>
          )}

          <div className="panel-foot">
            <CircleAlert size={14} />
            <span>Skyltningen på gatan gäller alltid. Taxekartan är vägledande.</span>
            <button type="button" onClick={() => setInfoOpen(true)}>Läs mer</button>
            {/* På de minsta skärmarna (≤360 px) flyttas "Visa fler" hit ur den
                scrollbara listan, så att sista kortet kan bli helt synligt. */}
            {hiddenResultCount > 0 && !areaLoading && !bootLoading && !warmLoading && (
              <button
                type="button"
                className="show-more-results show-more-foot"
                onClick={() => setResultWindow({ key: resultKey, limit: resultLimit + RESULTS_PAGE_SIZE })}
              >
                <ChevronDown size={15} /> Visa fler · {visibleResults.length} av {displayResults.length}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Pilen som tar tillbaka sökpanelen när den har glidit upp. Bara synlig på mobil. */}
      <button
        type="button"
        className={`panel-reveal ${panelCollapsed ? "is-visible" : ""}`}
        onClick={() => setPanelCollapsed(false)}
        aria-label="Visa sökpanelen"
        title="Visa sökpanelen"
        tabIndex={panelCollapsed ? 0 : -1}
      >
        <ChevronDown size={17} />
        <span>Sök parkering</span>
      </button>

      <div className="map-top-actions" aria-label="Snabbåtgärder">
        <button type="button" onClick={() => { if (panelCollapsed) { setPanelCollapsed(false); setPanelOpen(true); return; } setPanelOpen((open) => !open); }} className="list-button" aria-label={panelOpen ? "Dölj parkeringslistan" : "Visa parkeringslistan"} aria-pressed={panelOpen} title={panelOpen ? "Dölj lista" : "Visa parkeringar"} data-mobile-label="Lista">
          <ListFilter size={18} /> <span>{panelOpen ? "Dölj lista" : "Visa parkeringar"}</span>
        </button>
        <button type="button" onClick={() => void loadCurrentMapView()} className="fetch-view-button" disabled={areaLoading || !online} aria-label={areaLoading ? "Hämtar parkeringar i aktuell kartvy" : "Hämta parkeringar i aktuell kartvy"} title="Hämta kartvy" data-mobile-label={areaLoading ? "Hämtar" : "Kartvy"}>
          {areaLoading ? <RefreshCw className="spin" size={17} /> : <Search size={17} />} <span>{areaLoading ? "Hämtar..." : "Hämta kartvy"}</span>
        </button>
        <button type="button" onClick={saveOffline} className={canInstall ? "install-prompt-button" : offlineReady ? "offline-saved" : ""}>
          <Download size={17} /> <span>{isStandalone ? "Appen installerad" : canInstall ? "Ladda ner appen" : offlineProgress ? "Laddar ner..." : offlineReady ? "Offline redo" : "Spara offline"}</span>
        </button>
        <button type="button" className="utility-control favorites-control" onClick={() => setFavoritesOpen(true)} aria-label={`Favoriter, ${favorites.length} sparade`} title="Favoriter" data-mobile-label="Favoriter">
          <Heart size={17} fill={favorites.length ? "currentColor" : "none"} /> <span>Favoriter{favorites.length ? ` (${favorites.length})` : ""}</span>
        </button>
        <button type="button" className={`utility-control parked-control ${parkedCar ? "has-saved-car" : ""}`} onClick={() => parkedCar ? returnToParkedCar() : openParkedCar(true)} aria-label={parkedCar ? "Gå direkt till min parkerade bil" : "Spara var jag parkerade"} title={parkedCar ? "Gå till min bil" : "Var parkerade jag?"} data-mobile-label={parkedCar ? "Min bil" : "Spara bil"}>
          <CarFront size={17} /> <span>{parkedCar ? "Min bil" : "Spara bil"}</span>
        </button>
        <button type="button" className="utility-control profile-control" onClick={() => { setVehicleProfileDraft(vehicleProfile); setVehicleRegDraft(vehicleReg); setVehicleProfileOpen(true); }} aria-label={`Fordonsprofil, ${VEHICLE_PROFILES[vehicleProfile].label}`} title="Fordonsprofil" data-mobile-label="Profil">
          <Settings2 size={17} /> <span>{VEHICLE_PROFILES[vehicleProfile].label}</span>
        </button>
        <button type="button" onClick={() => setInfoOpen(true)} aria-label="Information"><Info size={18} /></button>
      </div>

      <div className={`map-controls${routeInfo?.tracking ? " is-driving" : ""}`} aria-label="Kartkontroller">
        <button type="button" onClick={() => mapRef.current?.zoomIn()} aria-label="Zooma in"><ZoomIn size={20} /></button>
        <button type="button" onClick={() => mapRef.current?.zoomOut()} aria-label="Zooma ut"><ZoomOut size={20} /></button>
        <button type="button" className={locating ? "locating" : ""} onClick={locateUser} aria-label="Hitta min position">
          {locating ? <RefreshCw className="spin" size={20} /> : <LocateFixed size={20} />}
        </button>
      </div>

      <AnimatePresence>
        {selectedParking && (
          <motion.aside
            className="place-sheet"
            initial={{ opacity: 0, y: 35, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 25, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 330, damping: 30 }}
          >
            <button className="sheet-close" type="button" onClick={() => setSelectedParking(null)} aria-label="Stäng"><X size={18} /></button>
            <div className="place-title">
              <span style={{ "--place-color": placeColor(selectedParking) } as React.CSSProperties}>
                {(selectedParking.evSpaces ?? 0) > 0 ? <Zap size={21} /> : (selectedParking.disabledSpaces ?? 0) > 0 ? <Accessibility size={21} /> : (selectedParking.mcSpaces ?? 0) > 0 ? <Bike size={21} /> : selectedParking.kind === "garage" ? <Warehouse size={21} /> : <ParkingCircle size={23} />}
              </span>
              <div>
                <small>{placeKindLabel(selectedParking)}</small>
                <h2>{selectedParkingCopy?.heading}</h2>
                <p>
                  {selectedParkingCopy?.detail}
                  {selectedParkingCopy && !selectedParkingCopy.detail.includes(selectedParking.area) ? `, ${selectedParking.area}` : ""}
                </p>
                {/* Taxorna visas i "Taxor enligt …"-raden – samma pris två gånger i samma panel döljs här (zon-/gratisstatus visas kvar). */}
                {!priceBoxBelow || selectedParking.free || isTariffId(selectedParking.tariff) || isFreeNow(selectedParking, priceNowByTariff) ? (
                  <span className="place-tariff" style={{ background: placeColor(selectedParking) }}>
                    {placeTariffLabel(selectedParking)}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="place-facts">
              {/* Taxorna står redan i "Taxor enligt …"-raden – upprepa inte prisrubriken, om inte status (gratis nu) behöver visas. */}
              {selectedParking.free || isFreeNow(selectedParking, priceNowByTariff) ? (
                <div className="place-fact"><small>Pris</small><strong>{selectedParking.free ? "Avgiftsfri" : isFreeNow(selectedParking, priceNowByTariff) ? freeNowLabel(selectedParking) : placeTariffLabel(selectedParking)}</strong></div>
              ) : null}
              {(selectedParking.rateList?.length ?? 0) > 0 ? (
                <p className="place-price-note place-rate-list">
                  <strong>{`Taxor enligt ${selectedParking.rateSource ?? "Stockholm Parkering"}`}</strong>
                  <span>{selectedParking.rateList?.join(" \u00b7 ")}</span>
                </p>
              ) : null}
              {selectedGarageZoneNote ? <p className="place-price-note">{selectedGarageZoneNote}</p> : null}
              {/* Samma uttryck som kortets avstånd (searchMatches) – kort och detalj
                  kan aldrig visa olika siffra. */}
              <div className="place-fact"><small>Avstånd</small><strong>{formatDistance(distanceById.get(selectedParking.id) ?? distanceKm(focusPosition, [selectedParking.lat, selectedParking.lng]))}</strong><span className="fact-ref">{distanceRefLabel}</span></div>
              {selectedParking.spaces ? <div className="place-fact"><small>Platser</small><strong>{selectedParking.spaces}</strong></div> : null}
              {(selectedParking.disabledSpaces ?? 0) > 0 ? <div className="place-fact"><small>Handikapp</small><strong>{`${selectedParking.disabledSpaces} ${selectedParking.disabledSpaces !== 1 ? "platser" : "plats"}`}</strong></div> : null}
              {(selectedParking.mcSpaces ?? 0) > 0 ? <div className="place-fact"><small>MC</small><strong>{`${selectedParking.mcSpaces} ${selectedParking.mcSpaces !== 1 ? "platser" : "plats"}`}</strong></div> : null}
              {(selectedParking.evSpaces ?? 0) > 0 ? (
                <div className="place-ev-details">
                  <div className="place-ev-header"><Zap size={16} /><small>Elladdning</small><strong>{`${selectedParking.evSpaces} ${selectedParking.evSpaces !== 1 ? "platser" : "plats"}`}</strong></div>
                  {evConnectionTotal(selectedParking) > 0 && evConnectionTotal(selectedParking) !== selectedParking.evSpaces ? (
                    <span className="place-ev-missing">{`Källan anger ${selectedParking.evSpaces} laddplatser och listar ${evConnectionTotal(selectedParking)} med kontaktuppgift – de resta saknar uppgift i källan.`}</span>
                  ) : null}
                  {selectedParking.evConnections?.map((c, i) => (
                    <div key={i} className="place-ev-conn">
                      <span className="ev-qty">{c.quantity} ×</span>
                      <span className="ev-status">{c.status}</span>
                      <span className="ev-type">{c.type}</span>
                      <span className="ev-power">{c.powerKW} kW</span>
                      {c.currentType && <span className="ev-current">{c.currentType}</span>}
                      {c.amps > 0 && c.voltage > 0 && <span className="ev-av">{c.amps}A {c.voltage}V</span>}
                    </div>
                  ))}
                  {!selectedParking.evConnections ? <span className="place-ev-missing">Ingen detaljerad information om laddkontakter finns tillgänglig för denna plats.</span> : null}
                  {selectedEvOperator ? (
                    <div className="place-ev-operator">
                      <small>Trolig operatör</small>
                      <strong>{selectedEvOperator.label}</strong>
                      <div className="operator-actions">
                        <button type="button" onClick={() => openExternalUrl(selectedEvOperator.site)}><ExternalLink size={15} /> Operatörens karta</button>
                        <button type="button" onClick={() => openExternalUrl(isIosDevice() ? selectedEvOperator.ios : selectedEvOperator.android)}><ExternalLink size={15} /> {isIosDevice() ? "App Store" : "Google Play"}</button>
                      </div>
                      <span>Operatören sköter laddning och betalning. Parkeringsregler kan vara separata.</span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            {selectedParking.source === "api" && selectedParking.kind === "garage" ? (
              <p className="occupancy-note"><strong>Beläggning:</strong> live saknas i öppna data. Kapaciteten ovan är total kapacitet, inte lediga platser just nu.</p>
            ) : null}
            {selectedParkingOfficialRate && (selectedParking.rateList?.length ?? 0) === 0 ? (
              <div className="rate-card">
                <CircleAlert size={17} />
                <div>
                  <small>{selectedRateLabel}</small>
                  <strong>{selectedParkingOfficialRate}</strong>
                </div>
              </div>
            ) : null}
            {selectedParking.serviceText ? (
              <div className="service-day-card">
                <Clock3 size={18} />
                <div>
                  <small>Städgata / servicetid</small>
                  <strong>{selectedParking.serviceText}</strong>
                  {selectedServiceOccurrence ? (
                    <span>{`Nästa tolkade tillfälle: ${formatServiceOccurrence(selectedServiceOccurrence, wallNow)}. Gäller den markerade gatusträckan.`}</span>
                  ) : (
                    <span>Schemat kunde inte tolkas automatiskt. Gäller den markerade gatusträckan.</span>
                  )}
                  <span>Kontrollera alltid vägmärket på plats.</span>
                </div>
              </div>
            ) : null}
            {selectedResidentPermit ? (
              <div className="rate-card resident-card">
                <MapPin size={17} />
                <div>
                  <small>Boendeparkering enligt föreskriften</small>
                  <strong>{selectedResidentPermit.unavailable ? "Ingen boendeparkering på den här platsen" : `${selectedResidentPermit.monthly ?? "–"} kr/månad eller ${selectedResidentPermit.daily ?? "–"} kr/dygn`}</strong>
                  <span>Tillståndskrav och område kontrolleras mot skyltningen. Taxan kommer från föreskriftstexten i appen.</span>
                </div>
              </div>
            ) : null}
            {discPanelOpen ? (
              <div className="disc-card">
                <TimerIcon size={17} />
                <div>
                  <small>P-skiva / maxtid</small>
                  {selectedParking.maxMinutes ? (
                    <strong>Max {formatDuration(selectedParking.maxMinutes * 60_000)} enligt skyltning</strong>
                  ) : (
                    <strong>Ingen maxtid rapporterad – välj tid manuellt</strong>
                  )}
                  {discTimer && discTimer.placeId === selectedParking.id ? (
                    <span className="disc-active">P-skiva igång · {discTimer.endsAt > clock ? `${formatDuration(discTimer.endsAt - clock)} kvar` : "tiden är ute – flytta bilen"}</span>
                  ) : null}
                  <div className="disc-presets" role="group" aria-label="Välj P-skivetid">
                    {DISC_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={discMinutes === preset ? "active" : ""}
                        aria-pressed={discMinutes === preset}
                        onClick={() => setDiscMinutes(preset)}
                      >
                        {formatDuration(preset * 60_000)}
                      </button>
                    ))}
                  </div>
                  {discTimer && discTimer.placeId === selectedParking.id ? (
                    <button type="button" onClick={cancelDiscTimer}>Avbryt P-skiva</button>
                  ) : (
                    <button type="button" className="modal-action" onClick={startDiscTimer}><TimerIcon size={16} /> Starta P-skiva · {formatDuration(discMinutes * 60_000)}</button>
                  )}
                  <span>Kontrollera alltid vägmärket på plats. Appen måste vara öppen för notisen.</span>
                  <div className="disc-card-actions">
                    {discPanelPinned ? null : (
                      <button type="button" className="disc-off" onClick={() => setDiscOpen(false)}><ChevronUp size={14} /> Dölj</button>
                    )}
                    <button type="button" className="disc-off" onClick={() => setDiscTimerEnabled(false)}><BellOff size={14} /> Visa inte P-skiva</button>
                  </div>
                </div>
              </div>
            ) : discEnabled ? (
              <button type="button" className="disc-add" onClick={() => setDiscOpen(true)} aria-expanded={false}>
                <ParkingDiscIcon size={22} />
                <span>
                  <strong>P-skiva</strong>
                  <small>
                    {selectedParking.maxMinutes
                      ? `Maxtid ${formatDuration(selectedParking.maxMinutes * 60_000)} enligt skyltning · lägg till påminnelse`
                      : "Lägg till maxtid och påminnelse när tiden går ut"}
                  </small>
                </span>
                <ChevronDown size={17} />
              </button>
            ) : (
              <button type="button" className="disc-restore" onClick={() => setDiscTimerEnabled(true)}>
                <BellOff size={14} /> P-skiva avstängd · Slå på
              </button>
            )}
            <p className="place-note"><CircleAlert size={15} />{selectedParkingTariff
              ? TARIFFS[selectedParkingTariff].hours
              : detailNoteText(selectedParking, selectedGarageZoneNote, selectedParkingOfficialRate)}</p>
            {selectedParking && selectedNavigation ? (
              <PaymentCard place={selectedParking} tariff={selectedParkingTariff} openExternalUrl={openExternalUrl} />
            ) : null}
            <div className="place-actions">
              <button type="button" className="primary-action" onClick={() => void buildRoute(selectedParking)} disabled={routeLoading}>
                {routeLoading ? <RefreshCw className="spin" size={18} /> : <Navigation size={18} />} Navigera hit
              </button>
            </div>
            <div className="place-utility-actions">
              <button type="button" className={isFavorite(selectedParking) ? "is-favorite" : ""} onClick={() => toggleFavorite(selectedParking)}>
                <Heart size={17} fill={isFavorite(selectedParking) ? "currentColor" : "none"} /> {isFavorite(selectedParking) ? "Sparad" : "Favorit"}
              </button>
              <button type="button" onClick={() => openParkedCar(true)}><CarFront size={17} /> Parkera här</button>
              <button type="button" onClick={() => void shareParking(selectedParking)}><Share2 size={17} /> Dela</button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {clickedPosition && clickedPlace && !selectedZone && (
          <motion.aside
            className="place-sheet clicked-sheet"
            initial={{ opacity: 0, y: 35, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 25, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 330, damping: 30 }}
          >
            <button className="sheet-close" type="button" onClick={() => setClickedPosition(null)} aria-label="Stäng"><X size={18} /></button>
            <div className="place-title">
              <span style={{ "--place-color": placeColor(clickedPlace) } as React.CSSProperties}>
                <MapPin size={23} />
              </span>
              <div>
                <small>Vald kartposition</small>
                {clickedLoading ? (
                  <div className="loader-dots"><span></span><span></span><span></span></div>
                ) : (
                  <h2>{clickedPlace.name}</h2>
                )}
                <p>{clickedPlace.address}</p>
                {clickedTariff ? (
                  <button
                    type="button"
                    className="place-tariff is-button"
                    style={{ background: placeColor(clickedPlace) }}
                    onClick={() => setSelectedZone(clickedTariff)}
                    title={`Visa reglerna för taxa ${clickedTariff}`}
                  >
                    {placeTariffLabel(clickedPlace)} · visa regler
                  </button>
                ) : (
                  <span className="place-tariff" style={{ background: placeColor(clickedPlace) }}>
                    Taxa ej karterad
                  </span>
                )}
              </div>
            </div>
            <div className="place-facts">
              <div className="place-fact">
                <small>Pris just nu</small>
                <strong>
                  {clickedPlace.tariff ? getCurrentPrice(clickedPlace.tariff).label : clickedPlace.priceText}
                </strong>
              </div>
              <div className="place-fact">
                <small>Områdestaxa</small>
                <strong>{clickedPlace.tariff ? `Taxa ${clickedPlace.tariff}` : "Se skyltning"}</strong>
              </div>
              <div className="place-fact">
                <small>Avstånd</small>
                <strong>{formatDistance(distanceKm(focusPosition, [clickedPlace.lat, clickedPlace.lng]))}</strong>
              </div>
            </div>
            <p className="place-note"><CircleAlert size={15} />{clickedPlace.note}</p>
            {clickedPlace.tariff && clickedNavigation ? (
              <PaymentCard place={clickedPlace} tariff={clickedPlace.tariff} openExternalUrl={openExternalUrl} />
            ) : null}
            <div className="place-actions">
              <button type="button" className="primary-action" onClick={() => void buildRoute(clickedPlace)} disabled={routeLoading}>
                {routeLoading ? <RefreshCw className="spin" size={18} /> : <Navigation size={18} />} Navigera hit
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {navTarget && (
          <motion.div className="modal-backdrop nav-picker-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={() => setNavTarget(null)}>
            <motion.section className="nav-picker" role="dialog" aria-modal="true" aria-label="Välj navigeringsapp" initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ duration: 0.18, ease: "easeOut" }} onClick={(event) => event.stopPropagation()}>
              <small>Kör till</small>
              <h2>{placeListCopy(navTarget).heading}</h2>
              <p>{placeListCopy(navTarget).detail}</p>
              <div className={`nav-picker-options${showApple ? " has-apple" : ""}`}>
                {showApple ? (
                  <button type="button" className="nav-apple" onClick={() => { void openNavigation("apple", navTarget.lat, navTarget.lng); setNavTarget(null); }}>
                    <span className="nav-logo nav-logo-full"><AppleMapsLogo /></span> Apple Maps
                  </button>
                ) : null}
                <button type="button" className="nav-google" onClick={() => { void openNavigation("google", navTarget.lat, navTarget.lng); setNavTarget(null); }}>
                  <span className="nav-logo"><GoogleMapsLogo /></span> Google Maps
                </button>
                <button type="button" className="nav-waze" onClick={() => { void openNavigation("waze", navTarget.lat, navTarget.lng); setNavTarget(null); }}>
                  <span className="nav-logo nav-logo-full"><WazeLogo /></span> Waze
                </button>
              </div>
              <button type="button" className="nav-picker-cancel" onClick={() => setNavTarget(null)}>Avbryt</button>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedZone && !selectedParking && (
          <motion.aside className="zone-sheet" initial={{ opacity: 0, y: 25 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}>
            <button className="sheet-close" type="button" onClick={() => setSelectedZone(null)} aria-label="Stäng"><X size={17} /></button>
            <span className="zone-number" style={{ background: TARIFFS[selectedZone].color }}>{selectedZone}</span>
            <div><small>Taxeområde {selectedZone}</small><h2>{getCurrentPrice(selectedZone).label}</h2><p>{TARIFFS[selectedZone].hours}</p></div>
            <button type="button" onClick={() => { selectCategory(selectedZone); setSelectedZone(null); }}>Visa parkeringar</button>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {routeInfo && (
          <motion.div className="route-banner" initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
            <span><Route size={22} /></span>
            <div>
              <small>{routeInfo.arrived ? "Framme" : routeInfo.fallback ? "Ungefärlig riktning" : routeInfo.tracking ? "Körläge aktivt" : "Snabbaste bilvägen"}</small>
              <strong>{routeInfo.arrived ? "Du är framme" : routeInfo.steps[routeInfo.currentStep]?.instruction ?? `${Math.max(1, Math.round(routeInfo.minutes))} min <i>·</i> ${formatDistance(routeInfo.distance)}`}</strong>
              <p>{routeInfo.arrived ? routeInfo.destination.name : `${formatRouteDistance(routeInfo.remainingMeters)} kvar · Till ${routeInfo.destination.name}`}</p>
              {!routeInfo.arrived && routeInfo.steps[routeInfo.currentStep + 1] ? <em>Nästa: {routeInfo.steps[routeInfo.currentStep + 1].instruction}</em> : null}
            </div>
            <button type="button" onClick={clearRoute} aria-label="Avsluta körläge"><X size={18} /></button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {discTimer && (
          <motion.div className="route-banner disc-banner" initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
            <span><TimerIcon size={20} /></span>
            <div>
              <small>{discTimer.endsAt > clock ? "P-skiva igång" : "P-skivan har gått ut"}</small>
              <strong>{discTimer.endsAt > clock ? `${formatDuration(discTimer.endsAt - clock)} kvar` : "Flytta bilen"} · {discTimer.placeName}</strong>
            </div>
            <button type="button" onClick={cancelDiscTimer} aria-label="Avbryt P-skiva"><X size={18} /></button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {favoritesOpen && (
          <motion.div className="modal-backdrop feature-modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setFavoritesOpen(false)}>
            <motion.section className="info-modal feature-modal" role="dialog" aria-modal="true" aria-labelledby="favorites-title" tabIndex={-1} initial={{ opacity: 0, y: 28, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18 }} onClick={(event) => event.stopPropagation()}>
              <button className="sheet-close" type="button" onClick={() => setFavoritesOpen(false)} aria-label="Stäng"><X size={19} /></button>
              <span className="info-icon favorite-icon"><Heart size={23} fill="currentColor" /></span>
              <h2 id="favorites-title">Favoritparkeringar</h2>
              <p>Dina sparade platser finns kvar på den här enheten.</p>
              {favorites.length ? (
                <div className="saved-place-list">
                  {favorites.map((favorite) => {
                    const copy = placeListCopy(favorite);
                    return (
                    <div className="saved-place-row" key={favorite.id}>
                      <button type="button" className="saved-place-main" onClick={() => showFavorite(favorite)}>
                        <span style={{ "--place-color": placeColor(favorite) } as React.CSSProperties}><ParkingCircle size={17} /></span>
                        <span><strong>{copy.heading}</strong><small>{copy.detail} · {placeTariffLabel(favorite)}</small></span>
                        <Navigation size={16} />
                      </button>
                      <button type="button" className="saved-place-remove" onClick={() => toggleFavorite(favorite)} aria-label={`Ta bort ${favorite.name}`}><Trash2 size={16} /></button>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <div className="feature-empty"><Heart size={27} /><strong>Inga favoriter ännu</strong><span>Öppna en parkering och tryck på Favorit.</span></div>
              )}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {parkedCarOpen && (
          <motion.div className="modal-backdrop feature-modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setParkedCarOpen(false)}>
            <motion.section className="info-modal feature-modal parked-car-modal" role="dialog" aria-modal="true" aria-labelledby="parked-car-title" tabIndex={-1} initial={{ opacity: 0, y: 28, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18 }} onClick={(event) => event.stopPropagation()}>
              <button className="sheet-close" type="button" onClick={() => setParkedCarOpen(false)} aria-label="Stäng"><X size={19} /></button>
              <span className="info-icon parked-car-icon"><CarFront size={24} /></span>
              <h2 id="parked-car-title">Var parkerade jag?</h2>
              {parkedCar && !parkedCarEditing ? (
                <>
                  <p className="saved-car-status"><Clock3 size={15} /> Sparad {new Date(parkedCar.savedAt).toLocaleString(SV_LOCALE, { dateStyle: "short", timeStyle: "short" })}</p>
                                      <div className={`car-price-card ${parkedCarPrice ? (parkedCarPrice.amount === 0 ? "is-free" : "is-paid") : parkedCar.priceLabel ? (parkedCar.priceLabel === "Gratis" ? "is-free" : "is-paid") : "is-unknown"}`}>
                    <span className="car-price-amount">
                      {parkedCarPrice ? (parkedCarPrice.amount === 0 ? "Gratis just nu" : `${parkedCarPrice.amount} kr/tim just nu`) : parkedCar.priceLabel ?? "Taxa ej karterad här"}
                    </span>
                    <span className="car-price-next">{parkedCarStatus}</span>
                    {parkedCar.tariffLabel ? <small>{parkedCar.tariffLabel}</small> : parkedCar.priceLabel ? <small>Pris sparat från platsen</small> : null}
                  </div>
                  {parkedCarServiceWarning ? (
                    <div className="service-day-card">
                      <Clock3 size={18} />
                      <div>
                        <small>Servicetid nära bilen</small>
                        <strong>{formatServiceOccurrence(parkedCarServiceWarning.occurrence, wallNow)}</strong>
                        <span>{parkedCarServiceWarning.place.address} · {parkedCarServiceWarning.place.serviceText}</span>
                        <span>Närmaste tolkade servicetid inom 75 meter. Kontrollera alltid vägmärket på plats.</span>
                      </div>
                    </div>
                  ) : null}
                  {parkedCarFreeBoundary || parkedCarServiceWarning ? (
                    <>
                      <button type="button" className={`reminder-toggle ${parkedCar.reminder ? "is-on" : ""}`} aria-pressed={parkedCar.reminder} onClick={toggleParkingReminder}>
                        {parkedCar.reminder ? <BellRing size={17} /> : <Bell size={17} />}
                        <span>
                          {parkedCar.reminder ? "Påminnelse är på" : parkedCarFreeBoundary ? "Påminn mig innan avgiften ändras" : "Påminn mig innan servicetiden börjar"}
                          <small>{parkedCar.reminder ? `Varnar ${reminderLeadOf(parkedCar)} min innan avgiften ändras eller servicetiden börjar. Appen måste vara öppen för systemnotisen.` : "Du får en notis i appen innan det händer."}</small>
                        </span>
                      </button>
                      {parkedCar.reminder ? (
                        <div className="reminder-leads" role="group" aria-label="Välj framförhållning för påminnelsen">
                          {REMINDER_LEAD_OPTIONS.map((lead) => (
                            <button
                              key={lead}
                              type="button"
                              className={reminderLeadOf(parkedCar) === lead ? "active" : ""}
                              aria-pressed={reminderLeadOf(parkedCar) === lead}
                              onClick={() => setReminderLead(lead)}
                            >
                              {lead} min
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                  <div className="parked-car-details">
                    <div><small>Plats</small><strong>{parkedCar.address}</strong><span>{parkedCar.lat.toFixed(5)}, {parkedCar.lng.toFixed(5)}</span></div>
                    {parkedCar.reg && <div><small>Bil</small><strong className="reg-plate">{parkedCar.reg}</strong></div>}
                    {parkedCar.spot && <div><small>Våning / plats</small><strong>{parkedCar.spot}</strong></div>}
                    {parkedCar.note && <div><small>Anteckning</small><strong>{parkedCar.note}</strong></div>}
                  </div>
                  <div className="feature-action-grid">
                    <button type="button" className="modal-action" onClick={returnToParkedCar}><MapPin size={17} /> Visa på kartan</button>
                    <button type="button" onClick={() => parkedCarAsPlace && void buildRoute(parkedCarAsPlace)}><Navigation size={17} /> Navigera</button>
                    <button type="button" onClick={() => setParkedCarEditing(true)}><Save size={17} /> Uppdatera</button>
                    <button type="button" className="danger-action" onClick={() => { setParkedCar(null); setParkedCarOpen(false); showNotice("Den sparade bilplatsen raderades"); }}><Trash2 size={17} /> Radera</button>
                  </div>
                </>
              ) : (
                <>
                  <p>Platsen väljs i ordningen: vald parkering, GPS, vald kartposition, sökt plats och sist kartans mittpunkt.</p>
                  <div className="candidate-location"><MapPin size={18} /><span><small>Sparas från {parkedCarCandidate.source === "parking" ? "vald parkering" : parkedCarCandidate.source === "gps" ? "GPS" : parkedCarCandidate.source === "search" ? "sökning" : "kartan"}</small><strong>{parkedCarCandidate.address}</strong>{parkedCarCandidateTariff && <em>{`Taxa ${parkedCarCandidateTariff} · ${getCurrentPrice(parkedCarCandidateTariff).label}`}</em>}</span></div>
                  <div className="feature-form">
                    <label><span>Våning eller plats <small>valfritt</small></span><input value={parkedCarSpot} onChange={(event) => setParkedCarSpot(event.target.value)} maxLength={40} placeholder="T.ex. plan 2, plats 48" /></label>
                    <label><span>Anteckning <small>valfritt</small></span><input value={parkedCarNote} onChange={(event) => setParkedCarNote(event.target.value)} maxLength={80} placeholder="T.ex. nära den blå entrén" /></label>
                  </div>
                  <div className="modal-actions feature-form-actions">
                    <button type="button" className="modal-action" onClick={saveParkedCar}><Save size={17} /> Spara bilens plats</button>
                    {parkedCar && <button type="button" onClick={() => setParkedCarEditing(false)}>Avbryt</button>}
                  </div>
                </>
              )}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {vehicleProfileOpen && (
          <motion.div className="modal-backdrop feature-modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setVehicleProfileOpen(false)}>
            <motion.section className="info-modal feature-modal" role="dialog" aria-modal="true" aria-labelledby="vehicle-profile-title" tabIndex={-1} initial={{ opacity: 0, y: 28, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18 }} onClick={(event) => event.stopPropagation()}>
              <button className="sheet-close" type="button" onClick={() => setVehicleProfileOpen(false)} aria-label="Stäng"><X size={19} /></button>
              <span className="info-icon"><Settings2 size={24} /></span>
              <h2 id="vehicle-profile-title">Fordonsprofil</h2>
              <p>Profilen sparas på enheten. Filtret ändras först när du trycker på Spara och använd.</p>
              <div className="vehicle-profile-grid">
                {(Object.keys(VEHICLE_PROFILES) as VehicleProfile[]).map((profile) => {
                  const option = VEHICLE_PROFILES[profile];
                  return (
                    <button type="button" key={profile} className={vehicleProfileDraft === profile ? "active" : ""} onClick={() => setVehicleProfileDraft(profile)}>
                      <span>{profile === "ev" ? <Zap size={20} /> : profile === "mc" ? <Bike size={20} /> : profile === "disabled" ? <Accessibility size={20} /> : <CarFront size={20} />}</span>
                      <strong>{option.label}</strong><small>{option.description}</small>
                    </button>
                  );
                })}
              </div>
              <h3 className="map-view-heading">Kartläge</h3>
              <p className="map-view-text">3D låter dig luta och vrida kartan med två fingrar. 2D håller den alltid platt.</p>
              <div className="vehicle-profile-grid map-view-grid">
                <button type="button" className={map3dEnabled ? "active" : ""} onClick={() => setMap3d(true)}>
                  <span><BoxIcon size={20} /></span>
                  <strong>3D</strong><small>Luta och vrid kartan</small>
                </button>
                <button type="button" className={!map3dEnabled ? "active" : ""} onClick={() => setMap3d(false)}>
                  <span><MapIcon size={20} /></span>
                  <strong>2D</strong><small>Platt karta norr-upp</small>
                </button>
              </div>
              <h3 className="map-view-heading">P-skiva-timer</h3>
              <p className="map-view-text">Maxtid från skyltningen och en nedräkning visas på varje platskort. Stäng av om du inte vill ha P-skivepåminnelser.</p>
              <div className="vehicle-profile-grid map-view-grid">
                <button type="button" className={discEnabled ? "active" : ""} onClick={() => setDiscTimerEnabled(true)}>
                  <span><ParkingDiscIcon size={20} /></span>
                  <strong>På</strong><small>Knapp på platskorten</small>
                </button>
                <button type="button" className={!discEnabled ? "active" : ""} onClick={() => setDiscTimerEnabled(false)}>
                  <span><BellOff size={20} /></span>
                  <strong>Av</strong><small>Ingen P-skiva</small>
                </button>
              </div>
              <h3 className="map-view-heading">Registreringsnummer <small className="optional-tag">valfritt</small></h3>
              <p className="map-view-text">Visas på det sparade bilkortet. Praktiskt med flera bilar eller hyrbil.</p>
              <label className="reg-input-label">
                <input
                  value={vehicleRegDraft}
                  onChange={(event) => setVehicleRegDraft(normalizeReg(event.target.value))}
                  maxLength={7}
                  placeholder="T.ex. ABC123"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Registreringsnummer"
                />
              </label>
              <button type="button" className="modal-action" onClick={saveVehicleProfile}><Settings2 size={17} /> Spara och använd {VEHICLE_PROFILES[vehicleProfileDraft].label}</button>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {infoOpen && (
          <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setInfoOpen(false)}>
            <motion.section className="about-sheet" role="dialog" aria-modal="true" aria-labelledby="info-title" tabIndex={-1} initial={{ opacity: 0, y: 28, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18 }} onClick={(event) => event.stopPropagation()}>
              <button className="sheet-close" type="button" onClick={() => setInfoOpen(false)} aria-label="Stäng"><X size={19} /></button>
              <div className="about-hero">
                <img src={`${import.meta.env.BASE_URL}icon-96.png`} alt="" width={56} height={56} />
                <div>
                  <h2 id="info-title">Parkera smartare i Stockholm</h2>
                  <p>Taxa, plats och pris – direkt på kartan.</p>
                </div>
              </div>
              <div className="about-stats">
                <span><strong>5</strong> taxeområden</span>
                <span><strong>Gratis</strong> utan konto</span>
                <span><strong>Offline</strong> när du vill</span>
              </div>
              <div className="legend-card" aria-label="Teckenförklaring på kartan">
                <strong className="legend-title">Teckenförklaring</strong>
                <div className="legend-rows">
                  <span className="legend-item"><i className="legend-dot" style={{ "--marker-color": "#172536" } as React.CSSProperties}>P</i>Parkering på gata eller mark – färgen följer taxan</span>
                  <span className="legend-item"><i className="legend-dot" style={{ "--marker-color": "#16a36f" } as React.CSSProperties}>G</i>Garage – färgen följer taxan; grönt betyder gratis</span>
                  <span className="legend-item"><i className="legend-dot" style={{ "--marker-color": "#7c3aed" } as React.CSSProperties}>E</i>Laddplats för elbil</span>
                  <span className="legend-item"><i className="legend-dot" style={{ "--marker-color": "#2563eb" } as React.CSSProperties}>H</i>Rörelsehindrad</span>
                  <span className="legend-item"><i className="legend-dot" style={{ "--marker-color": "#d97706" } as React.CSSProperties}>M</i>Motorcykel</span>
                </div>
              </div>
              <div className="support-card">
                <img src={`${import.meta.env.BASE_URL}kofi-coffee.png`} alt="" className="support-coffee-icon" width={72} height={72} />
                <div className="support-content">
                  <h3 className="support-title">☕ KAFFEVÄGGAN</h3>
                  <p className="support-desc">Stöd utvecklingen av ParkiSthlm genom att bjuda mig på en kaffe. Ditt bidrag hjälper till att hålla appen gratis, utan reklam och i ständig förbättring!</p>
                  <a href="https://ko-fi.com/nrnworld" target="_blank" rel="noreferrer" className="support-kofi-btn" onClick={(event) => { event.preventDefault(); openExternalUrl("https://ko-fi.com/nrnworld"); }}>
                    <img src={`${import.meta.env.BASE_URL}kofi-coffee.png`} alt="" width={18} height={18} />
                    <span>Klicka här för att bjuda på en kaffe</span>
                  </a>
                </div>
              </div>
              <div className="about-grid">
                {[
                  { icon: <Wallet size={18} />, title: "Taxor", text: "Priser och tider från Stockholms stad. Helgdagar och lokala avvikelser kan förekomma." },
                  { icon: <Database size={18} />, title: "Live-parkering", text: "Hämtas från OpenStreetMap och sparas i telefonen." },
                  { icon: <Moon size={18} />, title: "Städnatt", text: "Visar servicetider som börjar inom ett dygn. Sparade bilar varnas upp till 48 h i förväg." },
                  { icon: <Home size={18} />, title: "Boende", text: "Använder boendetaxan. Kontrollera tillstånd mot skylten." },
                  { icon: <CreditCard size={18} />, title: "Betalning", text: "Länkar till EasyPark, Parkster och Stockholm Parkering – zonkoden på skylten avgör." },
                  { icon: <Gauge size={18} />, title: "Beläggning", text: "Inget öppet flöde för lediga platser finns. Garage visar kapacitet, inte beläggning." },
                  { icon: <Database size={18} />, title: "Antal under passet", text: "Under ett pass hålls mängden oförändrad så att rubrik, Visa fler och antalet kort alltid stämmer. Hämtar du en ny kartvy tillkommer platser och antalet uppdateras." },
                  { icon: <Bell size={18} />, title: "Påminnelser", text: "Skapas lokalt i telefonen och kräver att appen har varit öppen." },
                  { icon: <WifiOff size={18} />, title: "Offline", text: "Karta, taxor och GPS fungerar utan nät. Ny sökning kräver internet. Vägvisning sker i Google Maps eller Waze." },
                  { icon: <ShieldCheck size={18} />, title: "Integritet", text: "Anonym statistik på webben, inga cookies. Appen skickar ingen statistik alls." },
                ].map((item) => (
                  <div className="about-card" key={item.title}>
                    <span className="about-card-icon">{item.icon}</span>
                    <strong>{item.title}</strong>
                    <small>{item.text}</small>
                  </div>
                ))}
              </div>
              <div className="warning-box"><CircleAlert size={18} /><span><strong>Viktigt:</strong> Vägmärken och skyltning på plats gäller alltid före kartan.</span></div>
              <div className="source-links">
                <a href="https://parkering.stockholm/betala-parkering/taxeomraden-avgifter/" target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); openExternalUrl("https://parkering.stockholm/betala-parkering/taxeomraden-avgifter/"); }}>Stockholms stads taxor <ExternalLink size={14} /></a>
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); openExternalUrl("https://www.openstreetmap.org/copyright"); }}>OpenStreetMap <ExternalLink size={14} /></a>
                <a href="https://nrnworld.one/ParkiSthlm/privacy.html" target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); openExternalUrl("https://nrnworld.one/ParkiSthlm/privacy.html"); }}>Integritetspolicy <ExternalLink size={14} /></a>
              </div>
              <button type="button" className="modal-action" onClick={() => { void saveOffline(); setInfoOpen(false); }}><Download size={17} /> {offlineReady ? "Offline-data är sparad" : offlineProgress ? "Laddar ner..." : "Gör appen redo offline"}</button>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {offlineDialogOpen && (
        <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOfflineDialogOpen(false)}>
          <motion.section className="info-modal" role="dialog" aria-modal="true" aria-labelledby="offline-dialog-title" tabIndex={-1} initial={{ opacity: 0, y: 28, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18 }} onClick={(e) => e.stopPropagation()}>
            <button className="sheet-close" type="button" onClick={() => setOfflineDialogOpen(false)} aria-label="Stäng"><X size={19} /></button>
            <span className="info-icon"><Download size={24} /></span>
            <h2 id="offline-dialog-title">Ladda ner offline-karta?</h2>
            <p>Kartrutor för det aktuella området (zoom {OFFLINE_MIN_ZOOM}–{OFFLINE_MAX_ZOOM}) laddas ner och sparas i telefonen. Efter nedladdning fungerar kartan, GPS:en och parkeringsdatan utan internet (även i flygplansläge).<br /><br /><strong>{offlineTiles.length} kartrutor</strong> · <strong>ca {offlineTileSizeLabel(offlineTiles.length)}</strong><br /><strong>Adressökning och vägvisning</strong> kräver fortfarande internet.</p>
            {offlineTiles.length > MAX_OFFLINE_TILES ? (
              <div className="warning-box"><CircleAlert size={18} /><span><strong>Området är för stort.</strong> Zooma in kartan och öppna rutan igen – max {MAX_OFFLINE_TILES} rutor per nedladdning.</span></div>
            ) : null}
            <div className="modal-actions">
              <button type="button" className="modal-action" onClick={startOfflineDownload} disabled={!offlineTiles.length || offlineTiles.length > MAX_OFFLINE_TILES}><Download size={17} /> Starta nedladdning</button>
              <button type="button" onClick={() => setOfflineDialogOpen(false)}>Avbryt</button>
            </div>
          </motion.section>
        </motion.div>
      )}

      <AnimatePresence>
        {pwaInstallOpen && installPlatform && (
          <motion.div
            className="modal-backdrop pwa-install-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismissPwaInstall}
          >
            <motion.section
              className="info-modal pwa-install-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-title"
              initial={{ opacity: 0, y: 28, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 18, scale: 0.98 }}
              onClick={(event) => event.stopPropagation()}
            >
              <span className="info-icon pwa-install-icon"><Download size={24} /></span>
              <p className="pwa-install-eyebrow">PARKERA I STHLM</p>
              <h2 id="pwa-install-title">{manualInstallHelp ? "Installera via Chrome-menyn" : "Ha kartan nära till hands"}</h2>
              {installPlatform === "android" && manualInstallHelp ? (
                <>
                  <p>Chrome har inte lämnat något automatiskt installationsanrop. Installera istället direkt från Chrome:</p>
                  <ol className="pwa-install-steps">
                    <li><span>1</span><div>Tryck på <strong>⋮</strong> uppe till höger i Chrome.</div></li>
                    <li><span>2</span><div>Välj <strong>Lägg till på startskärmen</strong> eller <strong>Installera app</strong>.</div></li>
                    <li><span>3</span><div>Välj <strong>Installera</strong>, inte Skapa genväg.</div></li>
                  </ol>
                </>
              ) : installPlatform === "android" ? (
                <>
                  <p>Installera Parkera i Sthlm som en riktig webbapp, inte som en vanlig genväg.</p>
                  <ol className="pwa-install-steps">
                    <li><span>1</span><div>Tryck på <strong>Installera appen</strong> nedan.</div></li>
                    <li><span>2</span><div>Om ingen ruta öppnas: välj webbläsarens meny och sedan <strong>Installera app</strong>.</div></li>
                  </ol>
                </>
              ) : (
                <>
                  <p>Du kan lägga till Parkera i Sthlm på hemskärmen och öppna den som en vanlig app.</p>
                  <ol className="pwa-install-steps">
                    <li><span>1</span><div>Tryck på <strong>Dela</strong> i Safari.</div></li>
                    <li><span>2</span><div>Välj <strong>Lägg till på hemskärmen</strong>.</div></li>
                    <li><span>3</span><div>Kontrollera att <strong>Öppna som webbapp</strong> är aktiverat och tryck på Lägg till.</div></li>
                  </ol>
                </>
              )}
              <div className="modal-actions pwa-install-actions">
                <button ref={installActionRef} type="button" className="modal-action" onClick={() => void handlePwaInstall()}>
                  <Download size={17} /> {manualInstallHelp ? "Fortsätt via Chrome-menyn" : installPlatform === "android" ? "Installera appen" : "Jag förstår"}
                </button>
                <button type="button" onClick={dismissPwaInstall}>Inte nu</button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {offlineProgress && (
        <motion.div className="toast" initial={{ opacity: 0, y: 18, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 14 }}>
          <div className="offline-progress">
            <RefreshCw className="spin" size={16} />
            <span>Laddar ner kartdata... {offlineProgress.cached}/{offlineProgress.total} rutor</span>
          </div>
          <div className="offline-progress-bar">
            <div className="offline-progress-fill" style={{ width: `${(offlineProgress.cached / offlineProgress.total) * 100}%` }} />
          </div>
        </motion.div>
      )}

      <AnimatePresence>
        {notice && (
          <motion.div className="toast" initial={{ opacity: 0, y: 18, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 14 }}>
            <Crosshair size={17} /> {notice}
            {noticeAction ? (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  setNotice(null);
                  setNoticeAction(null);
                  noticeAction.run();
                }}
              >
                {noticeAction.label}
              </button>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

export default App;
