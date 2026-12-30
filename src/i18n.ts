// Språkstöd: appens källtexter är svenska. På engelska översätts texten i gränssnittet i
// efterhand (ordlista + mönster), så att appens logik och sökord inte påverkas.
// Språkbytes utan omladdning: originaltexten finns kvar i en källa per nod, så
// översättningen kan slås in och ut utan att filter, scroll och kartläge nollställs.
import { EN } from "./i18n-en";

export type Lang = "sv" | "en";
const STORAGE_KEY = "parksthlm-lang";

function detectLang(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "sv" || stored === "en") return stored;
  } catch {
    // localStorage kan saknas i privata fönster.
  }
  // Välj svenska automatiskt om enheten har svenskt språk, annars engelska.
  try {
    if ((navigator.language || "").toLowerCase().startsWith("sv")) return "sv";
  } catch {
    // Fallback till engelska om navigator saknas.
  }
  return "en";
}

let currentLang: Lang = detectLang();

/**Aktivt språk – läs via funktionen så att ett byte utan omladdning syns i render.*/
export function getLang(): Lang { return currentLang; }
export function isEnglishNow(): boolean { return currentLang === "en"; }
export function getLocale(): string { return currentLang === "en" ? "en-GB" : "sv-SE"; }
/** Datum och klockslag alltid i svensk form (2026-12-20 16:10), även på engelska. */
export const SV_LOCALE = "sv-SE";

export function setLang(next: Lang) {
  if (next === currentLang) return;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ingen lagring tillgänglig – valet gäller då bara till nästa start.
  }
  currentLang = next;
  if (typeof document === "undefined") return;
  document.documentElement.lang = next;
  // Byt alla noder tillbaka till sitt ursprungspråk och översätt på nytt där det behövs.
  retranslateDocument();
  window.dispatchEvent(new Event("parksthlm-lang"));
}

const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

const DIRECTIONS: Record<string, string> = {
  vänster: "left", höger: "right", "svagt vänster": "slightly left", "svagt höger": "slightly right",
  "skarpt vänster": "sharp left", "skarpt höger": "sharp right",
};
const onto = (road?: string) => (road ? ` onto ${road}` : "");

// Delar av texten som är kategorinamn (lägre skiftläge i meddelanden).
const lower = (value: string) => translateCore(cap(value)).toLowerCase();
const sub = (value: string) => translateCore(value);
// Svansmening i en notis ("Träffarna är laddplatser.") översätts för sig.
const tail = (value: string) => (value.trim() ? ` ${translateCore(value.trim())}` : "");
// "garage + elbil" (gemener i ett meddelande) ska bli "Garage + EV", inte stå kvar.
const subci = (value: string) => translateCore(/^[a-zà-ö]/.test(value) ? cap(value) : value);

// "taxa 3 och taxa 2", "avgiftsfri och taxa 2", "uppgift utan taxa" -> engelska.
const rateWords = (value: string) =>
  value
    .replace(/taxa\s+(\d+)/gi, "tariff $1")
    .replace(/avgiftsfri/gi, "free")
    .replace(/uppgift utan taxa/gi, "a rate without a tariff number");

type Pattern = [RegExp, (m: RegExpExecArray) => string];
const WEEKDAY_EN: Record<string, string> = {
  måndag: "Monday", tisdag: "Tuesday", onsdag: "Wednesday", torsdag: "Thursday",
  fredag: "Friday", lördag: "Saturday", söndag: "Sunday",
};
// Föreskriftsrader: veckodag/tider och tidsfönster ("vardag utom vardag före sön- och helgdag") översätts ordagrant.
const DAYPHRASE = (value: string) => value
  .replace(/vardag utom vardag före sön- och helgdag/g, "weekdays except the day before Sundays and public holidays")
  .replace(/dag före helgdag/g, "day before public holiday")
  .replace(/sön- och helgdag/g, "Sundays and public holidays")
  .replace(/vardagar/g, "weekdays")
  .replace(/vardag/g, "weekdays")
  .replace(/helgdag/g, "public holiday")
  .replace(/måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag/g, (day) => WEEKDAY_EN[day] ?? day);
const regulationTail = (value: string) => value
  .replace(/^föreskrifter för samma sträcka anger (.+?)\.?$/, (_, rest: string) => `the regulations for the same stretch state ${rateWords2(rest)}.`)
  .replace(/^källorna anger olika pris\.?$/, "the sources give different prices.");
const rateWords2 = (value: string) => value
  .replace(/taxa\s+(\d+)/gi, "rate $1")
  .replace(/avgiftsfri/gi, "free of charge")
  .replace(/ och /g, " and ");
const PATTERNS: Pattern[] = [
  // Källhänvisningen till Stockholm Parkerings anläggning (utan taxorna, se "Taxor enligt …").
  [/^Pris enligt Stockholm Parkering \(Stockholms stad\) för anläggning (\S+)\.$/, (m) => `Price per Stockholm Parking (City of Stockholm) for facility ${m[1]}.`],
  // Föreskrift med tidsfönster, med eller utan veckodag (\"vardag utom …\") och med "Pris osäkert"-slutet.
  [/^Föreskrift: ([^·]+?) · (vardag utom vardag före sön- och helgdag|måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag) (\d{1,2}:\d{2}[–-]\d{1,2}:\d{2}) Pris osäkert: (.+)$/, (m) => `Regulation: ${m[1]} · ${DAYPHRASE(m[2])} ${m[3]} Price uncertain: ${regulationTail(m[4])}`],
  [/^Föreskrift: ([^·]+?) · Max (\d+) (min|tim) · (.+)$/, (m) => `Regulation: ${m[1]} · max ${m[2]} ${m[3] === "tim" ? "h" : "min"} · ${DAYPHRASE(m[4])}`],
  // Adressrad med våningsplan: "Arenavägen 25 plan 3 · Johanneshov" → "… level 3 · Johanneshov".
  [/^(?!Taxa|Föreskrift)([^·]+?) [Pp]lan (\d+) · ([^·]+)$/, (m) => `${m[1]} level ${m[2]} · ${m[3]}`],
  [/^Taxa (\d+)$/, (m) => `Tariff ${m[1]}`],
  [/^Taxa (\d+) enligt gatumarkeringen för (.+)\. Kontrollera alltid skylten på plats\.$/, (m) => `Tariff ${m[1]} according to the street marking for ${m[2]}. Always check the sign on site.`],
  [/^Taxa (\d+) enligt Stockholms stads taxeområde för den här punkten\. Kontrollera alltid skylten på plats\.$/, (m) => `Tariff ${m[1]} according to the City of Stockholm's tariff zone for this point. Always check the sign on site.`],
  [/^Taxa (\d+) – välj rätt zonkod i appen$/, (m) => `Tariff ${m[1]} – choose the right zone code in the app`],
  [/^Taxa (\d+) enligt (?:kartan|taxekartan)$/, (m) => `Tariff ${m[1]} per the map`],
  [/^Taxa (\d+) · (.+)$/, (m) => `Tariff ${m[1]} · ${sub(m[2])}`],
  [/^Stockholm · Taxa (\d+)$/, (m) => `Stockholm · Tariff ${m[1]}`],
  [/^Visa reglerna för taxa (\d+)$/, (m) => `Show the rules for tariff ${m[1]}`],
  [/^Taxa enligt Stockholms stad: (.+)$/, (m) => `Rate per City of Stockholm: ${sub(m[1])}`],
  [/^Taxa: (.+)\. (.+)$/, (m) => `Rate: ${sub(m[1])}. ${m[2]}`],
  [/^Stockholm Parkering: (.+), (.+)\.$/, (m) => `Stockholm Parkering: ${sub(m[1])}, ${m[2]}.`],
  // sub(m[1]) måste översätta resten av notisen ("Alla dagar … P-avgift …",
  // "Max 120 min · tisdag 08:00–16:00") – annars stannar föreskriftsdetaljerna
  // i svenska även när rubriken "Föreskrift:" blivit "Regulation:".
  [/^Föreskrift: ([\s\S]*?)( Pris osäkert[\s\S]*)?$/, (m) => `Regulation: ${sub(m[1])}${tail(m[2] ?? "")}`],
  [/^Laddkostnad enligt källan: (.+)$/, (m) => `Charging cost according to the source: ${m[1]}`],
  [/^Källans prisuppgift: (.+)$/, (m) => `The source's price statement: ${m[1]}`],
  [/^Stockholms stad · (.+)$/, (m) => `City of Stockholm · ${m[1]}`],
  [/^Gäller ej här \((\d+)\)$/, (m) => `Not applicable here (${m[1]})`],
  [/^Anläggning (\d+)$/, (m) => `Facility ${m[1]}`],
  [/^Nära (.+)$/, (m) => `Near ${m[1]}`],
  [/^Pågår nu till (.+)$/, (m) => `Ongoing until ${m[1]}`],
  [/^Idag (.+)$/, (m) => `Today ${m[1]}`],
  [/^I morgon (.+)$/, (m) => `Tomorrow ${m[1]}`],
  [/^Parkeringsgarage · (.+)$/, (m) => `Parking garage · ${sub(m[1])}`],
  // Körinstruktioner
  [/^Sväng (vänster|höger|svagt vänster|svagt höger|skarpt vänster|skarpt höger)(?: på (.+))?$/, (m) => `Turn ${DIRECTIONS[m[1]]}${onto(m[2])}`],
  [/^Håll (vänster|höger)(?: på (.+))?$/, (m) => `Keep ${DIRECTIONS[m[1]]}${onto(m[2])}`],
  [/^Fortsätt på (.+)$/, (m) => `Continue on ${m[1]}`],
  [/^Kör ut på (.+)$/, (m) => `Drive out onto ${m[1]}`],
  [/^Ta avfart (\d+) i rondellen(?: på (.+))?$/, (m) => `Take exit ${m[1]} at the roundabout${onto(m[2])}`],
  [/^Kör in i rondellen(?: på (.+))?$/, (m) => `Enter the roundabout${onto(m[1])}`],
  [/^Foga in(?: på (.+))?$/, (m) => `Merge${onto(m[1])}`],
  [/^(.+) kvar · Till (.+)$/, (m) => `${m[1]} left · To ${m[2]}`],
  [/^(\d+) min <i>·<\/i> (.+)$/, (m) => `${m[1]} min <i>·</i> ${m[2]}`],
  // Tider och avgifter
  // "Max 120 min · tisdag 08:00–16:00" – veckodagen efter punkten måste
  // översättas; den generella Max-mönstret under tar resten rå.
  [/^Max (.+) · (måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag) (.+)$/, (m) => `Max ${m[1]} · ${WEEKDAY_EN[m[2]]} ${m[3]}`],
  [/^Max (.+)$/, (m) => `Max ${m[1]}`],
  [/^Maxtid (.+) enligt skyltning · lägg till påminnelse$/, (m) => `Max time ${m[1]} according to signs · add a reminder`],
  [/^(\d+) platser$/, (m) => `${m[1]} spots`],
  [/^(\d+) plats$/, (m) => `${m[1]} spot`],
  [/^(.+) kvar$/, (m) => `${m[1]} left`],
  [/^(\d{1,2}:\d{2}) om (.+)$/, (m) => `${m[1]} in ${m[2]}`],
  [/^Gratis parkering från (.+)\.$/, (m) => `Free parking from ${m[1]}.`],
  [/^Avgift (\d+) kr\/tim börjar (.+)\.$/, (m) => `A fee of ${m[1]} SEK/h starts ${m[2]}.`],
  [/^Avgiften ändras till (\d+) kr\/tim (.+)\.$/, (m) => `The fee changes to ${m[1]} SEK/h ${m[2]}.`],
  [/^Avgiften börjar (.+) med (\d+) kr\/tim – flytta bilen eller betala\.$/, (m) => `The fee starts ${m[1]} at ${m[2]} SEK/h – move the car or pay.`],
  [/^Gratis parkering från (.+)$/, (m) => `Free parking from ${m[1]}`],
  [/^(\d+(?:[.,]\d+)?) kr\/tim (?:just nu|dagtid)$/, (m) => `${m[1]} SEK/h ${/dagtid/.test(m.input) ? "daytime" : "now"}`],
  [/^([\d–]+) kr\/månad eller ([\d–]+) kr\/dygn$/, (m) => `${m[1]} SEK/month or ${m[2]} SEK/day`],
  [/^(\d+(?:[.,]\d+)?)[–-](\d+(?:[.,]\d+)?) kr\/tim enligt APCOA$/, (m) => `${m[1]}–${m[2]} SEK/h according to APCOA`],
  // Parkerad bil och P-skiva
  [/^P-skivan har gått ut \((.+)\)\. Flytta bilen\.$/, (m) => `The parking disc has expired (${m[1]}). Move the car.`],
  [/^(\d+) min kvar på P-skivan \((.+)\)\.$/, (m) => `${m[1]} min left on the parking disc (${m[2]}).`],
  [/^P-skiva startad · (.+) – du får en notis när tiden går ut$/, (m) => `Parking disc started · ${m[1]} – you'll get a notification when time is up`],
  [/^Påminnelse (\d+) min innan avgiften ändras eller servicetiden börjar$/, (m) => `Reminder ${m[1]} min before the fee changes or the service time starts`],
  [/^Påminnelse på · (\d+) min innan avgiften ändras eller servicetiden börjar$/, (m) => `Reminder on · ${m[1]} min before the fee changes or the service time starts`],
  [/^Varnar (\d+) min innan avgiften ändras eller servicetiden börjar\. Appen måste vara öppen för systemnotisen\.$/, (m) => `Warns ${m[1]} min before the fee changes or the service time starts. The app must be open for the system notification.`],
  // sub på resten – annars stannar datum, "maj" och undantag ("utom under
  // tiden udda veckor") i svenska efter den engelska veckodagen.
  [/^Servicetid (.+): (.+)\. Flytta bilen i tid\.$/, (m) => `Service time ${sub(m[1])}: ${sub(m[2])}. Move the car in time.`],
  [/^Bilens plats sparades · (.+)$/, (m) => `Car location saved · ${sub(m[1])}`],
  [/^Servicetid (måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag) (.+)$/, (m) => `Service time ${WEEKDAY_EN[m[1]]} ${sub(m[2])}`],
  [/^(.+) · Servicetid (.+)$/, (m) => `${sub(m[1])} · Service time ${sub(m[2])}`],
  // sub(m[1]) — "Idag 14:00–15:00"/"I morgon …" måste översättas också.
  [/^Nästa tolkade tillfälle: (.+)\. Gäller den markerade gatusträckan\.$/, (m) => `Next interpreted occasion: ${sub(m[1])}. Applies to the marked street section.`],
  [/^(.+) sparad(?: · (.+))? – relevant filter är aktivt$/, (m) => `${m[1]} saved${m[2] ? ` · ${m[2]}` : ""} – the relevant filter is active`],
  [/^Favoriter, (\d+) sparade$/, (m) => `Favourites, ${m[1]} saved`],
  [/^Fordonsprofil, (.+)$/, (m) => `Vehicle profile, ${sub(m[1])}`],
  [/^Ta bort (.+)$/, (m) => `Remove ${m[1]}`],
  [/^Taxa ej karterad här$/, () => "Tariff not mapped here"],
  // Hämtning och meddelanden
  [/^Parkeringar nära (.+) har hämtats$/, (m) => `Parking near ${m[1]} was fetched`],
  [/^Delad parkering finns i listan: (.+)$/, (m) => `Shared parking is in the list: ${m[1]}`],
  [/^Delad parkering tillagd i kartan och listan: (.+)$/, (m) => `Shared parking added to the map and list: ${m[1]}`],
  [/^(\d+) källposter hämtades för (.+) i Stockholmsområdet$/, (m) => `${m[1]} source records were fetched for ${lower(m[2])} in the Stockholm area`],
  [/^(.+) är uppdaterat för hela Stockholmsområdet$/, (m) => `${sub(m[1])} is updated for the whole Stockholm area`],
  [/^All data för (.+) kunde inte hämtas just nu\. Sparad data visas\.$/, (m) => `All data for ${lower(m[1])} could not be fetched right now. Saved data is shown.`],
  [/^Visar (.+) inom (\d+) m från (.+)$/, (m) => `Showing ${lower(m[1])} within ${m[2]} m of ${sub(m[3])}`],
  [/^Kartvyn täcker mer än (\d+) km\. Visar (.+) inom (\d+) km från mitten – zooma in för fler platser\.$/, (m) => `The map view covers more than ${m[1]} km. Showing ${lower(m[2])} within ${m[3]} km of the centre – zoom in for more spots.`],
  [/^Visar (.+) i aktuell kartvy$/, (m) => `Showing ${lower(m[1])} in the current map view`],
  [/^(.+) i kartvyn$/, (m) => `${sub(m[1])} in the map view`],
  [/^(.+) i Stockholmsområdet$/, (m) => `${sub(m[1])} in the Stockholm area`],
  [/^kartans mitt \(max (\d+) km\)$/, (m) => `the map centre (max ${m[1]} km)`],
  [/^Området är för stort för offline-nedladdning\. Zooma in och försök igen \(max (\d+) rutor\)\.$/, (m) => `The area is too large for offline download. Zoom in and try again (max ${m[1]} tiles).`],
  [/^Kunde inte hämta (.+)$/, (m) => `Could not fetch ${m[1]}`],
  [/^Overpass svarade (\d+)$/, (m) => `Overpass responded ${m[1]}`],
  [/^Sparad (.+)$/, (m) => `Saved ${m[1]}`],
  [/^(\d+(?:\.\d+)?) MB$/, (m) => `${m[1]} MB`],
  [/^Max (\d+) min$/, (m) => `Max ${m[1]} min`],
  [/^(.+)-app(?:en)?$/, (m) => `${m[1]} app`],
  [/^Gatuparkering i taxeområde (\d+)\.(?: (.+))?$/, (m) => `Street parking in tariff zone ${m[1]}.${m[2] ? ` ${sub(m[2])}` : ""}`],
  [/^(.+) just nu$/, (m) => `${sub(m[1])} now`],
  [/^Pris osäkert – gratisuppgift mot taxa (\d+)$/, (m) => `Price uncertain — free claim vs tariff ${m[1]}`],
  [/^Källan uppger gratis, men platsen ligger i taxeområde (\d+) med avgift – skylten på platsen gäller\.?$/, (m) => `The source claims free parking, but the spot lies in fee zone ${m[1]} – the sign on site applies.`],
  [/^(\d+(?:[.,]\d+)?) kr\/(\d+) min$/, (m) => `${m[1]} SEK per ${m[2]} min`],
  [/^(\d+(?:[.,]\d+)?) kr per (\d+) min$/, (m) => `${m[1]} SEK per ${m[2]} min`],
  [/^Enligt OpenStreetMap: (.+)$/, (m) => `According to OpenStreetMap: ${sub(m[1])}`],
  [/^Taxa (\d+) – just nu gratis$/, (m) => `Tariff ${m[1]} – free right now`],
  [/^Taxa (\d+) gäller för gatuparkeringen runtom – garaget har en egen avgift som källan inte uppger\.$/, (m) => `Tariff ${m[1]} applies to the street parking around it – the garage has its own fee, which the source does not state.`],
  [/^Taxa (\d+) gäller för gatuparkeringen i området – garaget har en egen avgift som källan inte uppger\.$/, (m) => `Tariff ${m[1]} applies to the street parking in the area – the garage has its own fee, which the source does not state.`],
  [/^OpenStreetMap anger att avgift finns men uppger inget belopp\.$/, () => "OpenStreetMap states that a fee applies but gives no amount."],
  [/^OpenStreetMap anger (.+?) – parkeringsavgiften framgår inte\.$/, (m) => `OpenStreetMap states ${sub(m[1])} – the parking fee itself is not given.`],
  // Kombinerade etiketter ("Gata + Elbil", "Parkeringsgarage · Laddplats",
  // "Avstånd från kartans mitt") sätts ihop av delarna – annars blir det
  // kvar svenskt i engelska läget varje gång två översatta ord fogas ihop.
  [/^(.+?) \+ (.+)$/, (m) => `${subci(m[1])} + ${subci(m[2])}`],
  [/^(.+?) · (.+)$/, (m) => `${subci(m[1])} · ${subci(m[2])}`],
  [/^(.+?) (från kartans mitt|från sökplatsen|från din position)$/, (m) => `${subci(m[1])} ${sub(m[2])}`],
  [/^Källan uppger gratis, men platsen ligger i taxeområde (\d+) med avgift – skylten på platsen gäller\.?$/, (m) => `The source claims free parking, but the spot lies in fee zone ${m[1]} – the sign on site applies.`],
  // Sök- och återställningsnotiser: hela meningar med platsnamn i.
  [/^Sökresultat: (.+)$/, (m) => `Search results: ${m[1]}`],
  [/^Träffar på "(.+?)" – avstånden räknas från närmaste träffen\.?(.*)$/, (m) => `Matches for "${m[1]}" – distances are counted from the nearest match.${tail(m[2])}`],
  [/^Träffar på "(.+?)" – avstånden räknas från "(.+?)"\.?(.*)$/, (m) => `Matches for "${m[1]}" – distances are counted from "${m[2]}".${tail(m[3])}`],
  [/^Inga platser matchar (.+)$/, (m) => `No places match ${sub(m[1])}`],
  // Två taxor i listan måste översättas hela – den generella raden nedan lämnar annars "och 12 garage har" kvar.
  [/^(\d+) garage har (\d+(?:,\d+)?) kr\/tim och (\d+) garage har (\d+(?:,\d+)?) kr\/tim – beloppen kommer från Stockholms stads taxelista, per anläggning\.$/, (m) => `${m[1]} garages charge ${m[2]} SEK/h and ${m[3]} garages charge ${m[4]} SEK/h – the amounts come from the City of Stockholm's tariff list, per facility.`],
  [/^(\d+) garage har (.+?) – beloppen kommer från Stockholms stads taxelista, per anläggning\.$/, (m) => `${m[1]} garages are ${m[2]} – the amounts come from the City of Stockholm's tariff list, per facility.`],
  [/^Ingen plats matchar hela sökningen "(.+)" – listan visar träffarna på "(.+)"\.$/, (m) => `No place matches the whole search "${m[1]}" – the list shows the hits for "${m[2]}".`],
  [/^Taxor enligt (.+)$/, (m) => `Rates per ${sub(m[1])}`],
  [/^Stockholm Parkering – anläggningens egen sida$/, () => "Stockholm Parkering – the facility's own page"],
  [/^(.+?) – anläggningens egen sida$/, (m) => `${sub(m[1])} – the facility's own page`],
  [/^Ingen plats matchar hela sökningen "(.+?)" – listan visar träffarna på "(.+?)"\. Avstånden räknas från närmaste träffen\.?(.*)$/, (m) => `No place matches the whole search "${m[1]}" – the list shows the hits for "${m[2]}". Distances are counted from the nearest match.${tail(m[3])}`],
  [/^Pris enligt Stockholm Parkering \(Stockholms stad\) f\u00f6r anläggning ([^:]+): (.+)\.$/, (m) => `Price per Stockholm Parkering (City of Stockholm) for facility ${m[1]}: ${sub(m[2])}.`],
  // Generell variant efter den specifika "Pris enligt Stockholm Parkering …" ovan:
  // "Pris enligt Parkaden AB (parkaden.se)" m.fl. ska också bli engelska.
  [/^Pris enligt (.+)$/, (m) => `Price per ${sub(m[1])}`],
  [/^(\d+) sträckor$/, (m) => `${m[1]} sections`],
  [/^Gatuparkering · (\d+) sträckor$/, (m) => `Street parking · ${m[1]} sections`],
  [/^Parkeringsgarage · (\d+) sträckor$/, (m) => `Parking garage · ${m[1]} sections`],
  [/^Pris osäkert – samma sträcka är taxerad taxa (\d+) och taxa (\d+)$/, (m) => `Price uncertain – the same stretch is rated tariff ${m[1]} and tariff ${m[2]}`],
  [/^Pris osäkert: föreskrifter för samma sträcka anger taxa (\d+) och taxa (\d+)\..*$/, (m) => `Price uncertain: regulations for the same stretch state tariff ${m[1]} and tariff ${m[2]}. Check the current signage on site.`],
  [/^Pris osäkert: föreskrifter för samma sträcka anger (.+?)\. Kontrollera aktuell skyltning på plats\.$/, (m) => `Price uncertain: the regulations for the same stretch state ${rateWords(m[1])}. Check the current signage on site.`],
  [/^(\d+) platser matchar, men ingen av dem har en gatadress i källan – kontrollera platsen på stan\.$/, (m) => `${m[1]} places match, but none of them has a street address in the source – check the spot on site.`],
  [/^(\d+) träffar på "(.+)" – men inga av dem matchar (.+)$/, (m) => `${m[1]} matches for "${m[2]}" – but none of them match ${sub(m[3])}`],
  // PR14: priskällan står i etiketten, träfftypen i notisen och laddantelet kan
  // skilja sig från antalet kontakter – alla tre är satser med variabel text.
  [/^Avgift enligt (.+)$/, (m) => `Fee per ${sub(m[1])}`],
  [/^Träffarna är (\d+) laddplatser? och (\d+) (?:andra|annan) platser?\.?$/, (m) => `The matches are ${m[1]} charging spot${m[1] === "1" ? "" : "s"} and ${m[2]} other spot${m[2] === "1" ? "" : "s"}.`],
  [/^Träffen är en laddplats\.?$/, () => "The match is a charging spot."],
  [/^Träffarna är parkeringshus\.$/, () => "The matches are parking garages."],
  [/^Källan anger (\d+) laddplatser och listar (\d+) med kontaktuppgift – de resta saknar uppgift i källan\.$/, (m) => `The source states ${m[1]} charging spots and lists ${m[2]} with connector details; the rest are unspecified in the source.`],
  [/^Timtaxa publiceras inte – priset nedan gäller abonnemang\.$/, () => "No hourly rate is published – the price below is a subscription."],
  [/^Taxan för området gäller gatuparkeringen runtom – garaget har en egen avgift som källan inte uppger\.$/, () => "The area tariff applies to the street parking around it – the garage has its own fee, which the source does not state."],
  // Listrubriker med område: "Garage nära Slussen", "Gata nära Vasastan". Sist i listan
  // så att "Parkeringar nära … har hämtats" och "Nära …" fortsatt matchar först.
  [/^(.+) nära (.+)$/, (m) => `${sub(m[1])} near ${m[2]}`],
  // Delade taxor i listan: "15 garage har 60 kr/tim och 12 garage har 95 kr/tim – …"
];

// Föreskriftstexter från stadens öppna data (t.ex. "Alla dagar 00:00-24:00") översätts ordvis.
const WORDS: [RegExp, string][] = [
  [/\bAlla dagar\b/g, "All days"], [/\bVardagar\b/g, "Weekdays"], [/\bvardagar\b/g, "weekdays"],
  [/\bLördagar\b/g, "Saturdays"], [/\blördagar\b/g, "Saturdays"], [/\bSöndagar\b/g, "Sundays"], [/\bsöndagar\b/g, "Sundays"],
  [/\bhelgdagar\b/g, "public holidays"], [/\bHelgdagar\b/g, "Public holidays"], [/\bdag före helgdag\b/g, "day before a public holiday"],
  // \b funkar inte före ö (å/ä/ö räknas inte som \w i JavaScript) – därför
  // teckenklassen \p{L} som vänstergräns, annars översätts "övrig tid" aldrig.
  [/(?<![\p{L}])övrig tid/giu, "other times"], [/\bdygnet runt\b/g, "around the clock"], [/\boch\b/g, "and"],
  [/\bboende\b/g, "residents"], [/\bBoende\b/g, "Residents"],
  // Frasen före det generella "endast": "…, P-avgift, endast besök".
  [/\bendast besök\b/g, "visitors only"], [/\bEndast besök\b/g, "Visitors only"],
  [/\bendast\b/g, "only"], [/\bEndast\b/g, "Only"],
  [/\bP-avgift\b/g, "parking fee"], [/\bavgiftsfri\b/g, "free of charge"], [/\bAvgiftsfri\b/g, "Free of charge"],
  [/\breserverad\b/g, "reserved"], [/\bReserverad\b/g, "Reserved"],
  [/\bBesöksparkering\b/g, "Visitor parking"], [/\bKvällsparkering\b/g, "Evening parking"],
  [/\bNattparkering\b/g, "Night parking"], [/\bDygnsparkering\b/g, "24-hour parking"],
  [/\b Kväll\+Natt\b/g, " Evening+night"],
  [/\bgatuparkering\b/g, "street parking"], [/\bGatuparkering\b/g, "Street parking"],
  [/\bmarkparkering\b/g, "surface parking"], [/\bMarkparkering\b/g, "Surface parking"],
  [/\bmåndag\b/g, "Monday"], [/\btisdag\b/g, "Tuesday"], [/\bonsdag\b/g, "Wednesday"],
  [/\btorsdag\b/g, "Thursday"], [/\bfredag\b/g, "Friday"], [/\blördag\b/g, "Saturday"], [/\bsöndag\b/g, "Sunday"],
  [/\bmån\b/g, "Mon"], [/\btis\b/g, "Tue"], [/\bons\b/g, "Wed"], [/\btor\b/g, "Thu"], [/\bfre\b/g, "Fri"],
  // Stadens taxor, föreskrifter och servicetider: ord och fraser som återkommer i
  // text utan heltalsmönster. Längre fraser före de kortare ord som ingår i dem.
  // kr-enheter som post() inte känner igen ("kr/till 18:00", "kr/31 dygn").
  [/kr\/till (\d{1,2}:\d{2})/g, "SEK until $1"],
  [/kr\/1:a timme därefter/g, "SEK for the 1st hour, then"],
  [/kr\/(\d+) timme därefter/g, "SEK for $1 hour, then"],
  [/kr\/1:a timme\b/g, "SEK for the 1st hour"],
  [/kr\/(\d+) timme/g, "SEK for $1 hour"],
  [/kr\/(\d+) timmar/g, "SEK per $1 hours"],
  [/kr\/(\d+) dygn/g, "SEK per $1 days"],
  [/kr\/vecka\b/g, "SEK/week"], [/kr\/kväll\b/g, "SEK/evening"], [/kr\/natt\b/g, "SEK/night"],
  [/kr\/dyr\b/g, "SEK/day"], [/kr\/darefter\b/g, "SEK thereafter"], [/kr\/kWh\b/g, "SEK/kWh"],
  [/\bdärefter\b/g, "then"], [/\bDärefter\b/g, "Then"],
  // \b före "timme" får inte slå mot snedstrecken i "kr/timme" – post() sköter
  // kr/tim och kr/timme självt.
  [/\btimmar\b/g, "hours"], [/(?<!\/)\btimme\b/g, "hour"],
  // Veckodagsfraser i aktiva tider ("Lör-sön/helgdag", "Mån-lör").
  [/\bLör-sön\/helgdag\b/g, "Sat-Sun/public holidays"],
  [/\bLö\/sö\/helgdag\b/g, "Sat/Sun/public holidays"],
  [/\bLör-sön\b/g, "Sat-Sun"],
  [/\bMån-lör\b/g, "Mon-Sat"],
  [/\bsön- och helgdag\b/g, "Sundays and public holidays"],
  // Ordbytet "och"→"and" ovanför hinner korrumpera frasen innan den nås.
  [/\bsön- and helgdag\b/g, "Sundays and public holidays"],
  [/\bhelgdag\b/g, "public holiday"],
  [/\bVardag\b/g, "Weekday"], [/\bvardag\b/g, "weekday"],
  [/\bUtom\b/g, "Except"], [/\butom\b/g, "except"],
  [/\bföre\b/g, "before"], [/\bFöre\b/g, "Before"],
  [/\bklockan\b/g, "at"],
  // Servicetiders undantag: "utom under tiden udda veckor 1 maj - 31 oktober".
  [/utom under tiden/g, "except during"],
  [/\bunder tiden\b/g, "during"],
  [/\budda veckor\b/g, "odd weeks"], [/\bjämna veckor\b/g, "even weeks"],
  [/\bveckor\b/g, "weeks"], [/\bvecka\b/g, "week"],
  [/\bmaj\b/g, "May"], [/\bjuni\b/g, "June"], [/\bjuli\b/g, "July"],
  [/\baugusti\b/g, "August"], [/\bseptember\b/g, "September"], [/\boktober\b/g, "October"],
  [/\bnovember\b/g, "November"], [/\bdecember\b/g, "December"], [/\bjanuari\b/g, "January"],
  [/\bfebruari\b/g, "February"], [/\bmars\b/g, "March"],
  [/\b3:e\b/g, "3rd"], [/(\d+):e\b/g, "$1th"],
  [/\binklusive\b/g, "including"], [/\binkl\b/g, "incl."],
  [/\balla dagar\b/g, "all days"],
  [/\beller\b/g, "or"],
  [/\bIngen\b/g, "No"], [/\bingen\b/g, "no"],
  [/\bboendeparkering\b/g, "resident parking"], [/\bBoendeparkering\b/g, "Resident parking"],
  [/\btaxa\s+(\d+)/g, "tariff $1"], [/\bTaxa\s+(\d+)/g, "Tariff $1"],
  [/\bAvgift\b/g, "Fee"], [/\bavgift\b/g, "fee"],
  [/\bTaxa\b/g, "Tariff"], [/\btaxa\b/g, "tariff"],
  [/\bstädning\b/g, "cleaning"],
  [/\bAllmän\b/g, "General"], [/\ballmän\b/g, "general"],
  [/\brörelsehindrad\b/g, "disabled"], [/\bRörelsehindrad\b/g, "Disabled"],
  [/\bNej\b/g, "No"], [/\bJa\b/g, "Yes"], [/\bja\b/g, "yes"],
  // Parkeringsformer i stadens taxlistor.
  [/\bInfartsparkering\b/g, "Park-and-ride parking"],
  [/\bDagparkering\b/g, "Day parking"],
  [/\bPersonalparkering\b/g, "Staff parking"],
  [/\bKvälls och nattparkering\b/g, "Evening and night parking"],
  [/\bTidsreglerat parkerings-\/stoppförbud\b/g, "Time-restricted parking and stopping ban"],
  [/\bparkering\b/g, "parking"], [/\bParkering\b/g, "Parking"],
  // Versala veckodagar: subci kapitaliserar första ordet i en deltext.
  [/\bMåndag\b/g, "Monday"], [/\bTisdag\b/g, "Tuesday"], [/\bOnsdag\b/g, "Wednesday"],
  [/\bTorsdag\b/g, "Thursday"], [/\bFredag\b/g, "Friday"], [/\bLördag\b/g, "Saturday"], [/\bSöndag\b/g, "Sunday"],
  [/\bMån\b/g, "Mon"], [/\bTis\b/g, "Tue"], [/\bOns\b/g, "Wed"], [/\bTor\b/g, "Thu"],
  [/\bFre\b/g, "Fri"], [/\bLör\b/g, "Sat"], [/\bSön\b/g, "Sun"],
  // Ord som återkommer i korta pris- och regeltexter utan heltalsmönster.
  [/\bfri\b/g, "free"], [/\bfritt\b/g, "free"], [/\bFritt\b/g, "Free"],
  [/\bfria\b/g, "free"], [/\bFria\b/g, "Free"],
  [/\bmed\b/g, "with"],
  [/\bdagar\b/g, "days"], [/\bdag\b/g, "day"], [/\bDag\b/g, "Day"],
  [/\bhelg\b/g, "weekend"], [/\bHelg\b/g, "Weekend"],
  [/\bute\b/g, "outdoors"],
  [/(?<!kr\/)\bdygn\b/g, "day"],
  [/\bkameraparkering\b/g, "camera parking"], [/\bKameraparkering\b/g, "Camera parking"],
  [/\bskyltningen\b/g, "the signage"], [/\bskyltning\b/g, "signage"], [/\bSkyltning\b/g, "Signage"],
  [/\binfart\b/g, "entrance"], [/\bInfart\b/g, "Entrance"],
  [/\benligt\b/g, "according to"], [/\bEnligt\b/g, "According to"],
  [/\bgatumarkeringen\b/g, "the street marking"], [/\bgatumarkering\b/g, "street marking"],
  [/\bparkeringsgarage\b/g, "parking garage"], [/\bParkeringsgarage\b/g, "Parking garage"],
  [/\bi\b/g, "in"], [/\bpå\b/g, "on"],
  [/\bfrån\b/g, "from"], [/\bFrån\b/g, "From"],
  [/\butan\b/g, "without"], [/\bUtan\b/g, "Without"],
  [/\bvid\b/g, "at"], [/\befter\b/g, "after"], [/\bEfter\b/g, "After"],
  [/\bgratis\b/g, "free"], [/\bGratis\b/g, "Free"],
  [/\bpriset\b/g, "the price"], [/\bpris\b/g, "price"], [/\bPris\b/g, "Price"],
  [/\bär\b/g, "is"], [/\bÄr\b/g, "Is"],
  [/\binte\b/g, "not"], [/\bInte\b/g, "Not"],
  [/\bhär\b/g, "here"], [/\bHär\b/g, "Here"],
  [/\bplatsen\b/g, "the place"], [/\bplats\b/g, "spot"], [/\bPlats\b/g, "Spot"],
  [/\bparkeringsklubb\b/g, "parking club"],
  [/\bkundklubb\b/g, "loyalty club"], [/\bklubb\b/g, "club"], [/\bKlubb\b/g, "Club"],
  // Domäner som helio.se och parkaden.se lämnas orörda: "se" efter punkt är en del av adressen.
  [/(?<![\p{L}\d.\/@-])Se(?![\p{L}\d\/-])/gu, "See"], [/(?<![\p{L}\d.\/@-])se(?![\p{L}\d\/-])/gu, "see"],
  [/\böppen\b/g, "open"], [/\bÖppen\b/g, "Open"], [/\böppet\b/g, "open"], [/\bÖppet\b/g, "Open"],
  [/\bplatser\b/g, "spaces"], [/\bPlatser\b/g, "Spaces"],
  [/\bverifierad\b/g, "verified"], [/\bverifierat\b/g, "verified"], [/\bVerifierad\b/g, "Verified"],
  [/\bkontrollera\b/g, "check"], [/\bKontrollera\b/g, "Check"],
  [/\baktuell\b/g, "current"], [/\bAktuell\b/g, "Current"],
  [/\bmedlemmar\b/g, "members"],
  [/\blängre\b/g, "longer"], [/\bLängre\b/g, "Longer"],
  [/\btid\b/g, "time"], [/\bTid\b/g, "Time"],
  [/\binom\b/g, "within"], [/\bInom\b/g, "Within"],
  [/\bbetalautomat\b/g, "payment machine"], [/\bautomat\b/g, "machine"],
  [/\bzon\b/g, "zone"], [/\bZon\b/g, "Zone"],
  [/\bvälj\b/g, "choose"], [/\bVälj\b/g, "Choose"],
  [/\butomhus\b/g, "outdoors"], [/\bgaragetak\b/g, "garage roof"],
  [/\böverskjutande\b/g, "exceeding"], [/\bÖverskjutande\b/g, "Exceeding"],
  [/\bkopplat\b/g, "linked"],
  [/\bev\./g, "any"], [/\bmaxtid\b/g, "max time"],
  [/\bBetala\b/g, "Pay"], [/\bbetalas\b/g, "is paid"],
  [/\bStöder\b/g, "Supports"],
  // formatServiceOccurrence i App.tsx.
  [/\bPågår nu till\b/g, "Running until"],
  [/\bI morgon\b/g, "Tomorrow"], [/\bIdag\b/g, "Today"], [/\bidag\b/g, "today"],
  [/\bkvar\b/g, "left"],
  // Taxetabeller (gatuparkering och garage): ord som annars blir kvar på svenska.
  [/(?<![\p{L}])Besöksparkering(?![\p{L}])/gu, "Visitor parking"], [/(?<![\p{L}])Kvällsparkering(?![\p{L}])/gu, "Evening parking"],
  [/(?<![\p{L}])Vardag(?![\p{L}])/gu, "Weekday"], [/(?<![\p{L}])vardag(?![\p{L}])/gu, "weekday"],
  [/(?<![\p{L}])helg(?![\p{L}])/gu, "weekend"], [/(?<![\p{L}])Helg(?![\p{L}])/gu, "Weekend"],
  [/(?<![\p{L}])kväll(?![\p{L}])/gu, "evening"], [/(?<![\p{L}])kvällar(?![\p{L}])/gu, "evenings"],
  [/(?<![\p{L}])Mån-fre(?![\p{L}])/gu, "Mon–Fri"], [/(?<![\p{L}])lör-sön(?![\p{L}])/gu, "Sat–Sun"], [/(?<![\p{L}])sön-(?![\p{L}])/gu, "Sun–"],
  [/(?<![\p{L}])därefter(?![\p{L}])/gu, "then"], [/(?<![\p{L}])påbörjad(?![\p{L}])/gu, "started"],
  [/(?<![\p{L}])gratis(?![\p{L}])/gu, "free"], [/(?<![\p{L}])Gratis(?![\p{L}])/gu, "Free"],
  [/(?<![\p{L}])Maxtaxa(?![\p{L}])/gu, "Maximum charge"], [/(?<![\p{L}])maxtaxa(?![\p{L}])/gu, "maximum charge"],
  [/(?<![\p{L}])Första timmen(?![\p{L}])/gu, "First hour"], [/(?<![\p{L}])timmen(?![\p{L}])/gu, "hour"],
  [/(?<![\p{L}])per dag(?![\p{L}])/gu, "per day"], [/(?<![\p{L}])per påbörjad(?![\p{L}])/gu, "per started"],
  [/(?<![\p{L}])platser(?![\p{L}])/gu, "spaces"], [/(?<![\p{L}])laddplatser(?![\p{L}])/gu, "charging spaces"],
  [/(?<![\p{L}])fri höjd(?![\p{L}])/gu, "clearance height"], [/(?<![\p{L}])Zonkod(?![\p{L}])/gu, "Zone code"],
];
const wordwise = (value: string) => WORDS.reduce((text, [pattern, to]) => text.replace(pattern, to), value);

function post(value: string): string {
  return value
    .replace(/(\d),(\d)/g, "$1.$2")
    // \b räknar å/ä/ö som skiljetecken, så ordgränserna skrivs med bokstavsklassen \p{L}.
    .replace(/(?<![\p{L}])kr\/(?:timme|tim)(?![\p{L}])/gu, "SEK/h")
    .replace(/(?<![\p{L}])kr\/månad(?![\p{L}])/gu, "SEK/month")
    .replace(/(?<![\p{L}])kr\/dygn(?![\p{L}])/gu, "SEK/day")
    .replace(/(?<![\p{L}])kr\/kväll(?![\p{L}])/gu, "SEK/evening")
    .replace(/(?<![\p{L}])kr\/natt(?![\p{L}])/gu, "SEK/night")
    .replace(/(?<![\p{L}])kr\/vecka(?![\p{L}])/gu, "SEK/week")
    .replace(/(?<![\p{L}])kr\/min(?![\p{L}])/gu, "SEK/min")
    .replace(/(?<![\p{L}])kr\/(\d+) min(?![\p{L}])/gu, "SEK/$1 min")
    .replace(/(?<![\p{L}])kr per (\d+) min(?![\p{L}])/gu, "SEK per $1 min")
    .replace(/(?<![\p{L}])kr\/kwh/giu, "SEK/kWh")
    .replace(/(?<![\p{L}\/])kr(?![\p{L}\/])/gu, "SEK")
    .replace(/(\d) tim(?![\p{L}])/gu, "$1 h")
    .replace(/(\d) dygn(?![\p{L}])/gu, "$1 days");
}

function translateCore(core: string): string {
  let result: string | undefined = EN[core];
  if (result === undefined) {
    for (const [pattern, build] of PATTERNS) {
      const match = pattern.exec(core);
      if (match) {
        result = build(match);
        break;
      }
    }
  }
  // Flera meningar i rad: översätt var och en för sig om hela texten saknas.
  if (result === undefined && /\.\s+\S/.test(core)) {
    const parts = core.split(/(?<=\.)\s+/);
    if (parts.length > 1 && parts.some((part) => EN[part] !== undefined)) {
      result = parts.map((part) => translateCore(part)).join(" ");
    }
  }
  if (result === undefined) result = wordwise(core);
  return post(result ?? core);
}

/** Översätter en svensk text till valt språk (svenska returneras oförändrad). */
export function tr(source: string): string {
  if (currentLang !== "en" || !source) return source;
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(source);
  if (!match) return source;
  const core = normalize(match[2]);
  if (!core) return source;
  return match[1] + translateCore(core) + match[3];
}

const TRANSLATED_ATTRIBUTES = ["placeholder", "aria-label", "title", "alt", "data-mobile-label"];
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "CANVAS", "TEXTAREA", "INPUT", "NOSCRIPT"]);

type Record_ = { source: string; shown: string };
const textState = new WeakMap<Node, Record_>();
const attrState = new WeakMap<Element, Map<string, Record_>>();

function translateText(node: Text) {
  const parent = node.parentElement;
  if (!parent || SKIP_TAGS.has(parent.tagName) || parent.closest("[translate='no']")) return;
  const current = node.data;
  const known = textState.get(node);
  if (currentLang !== "en") {
    // Svenska läget: återställ översatta noder till sin originaltext.
    if (known && known.shown === current && known.source !== current) node.data = known.source;
    return;
  }
  if (known && known.shown === current) return;
  const source = known && known.shown === current ? known.source : current;
  const translated = tr(source);
  textState.set(node, { source, shown: translated });
  if (translated !== current) node.data = translated;
}

function translateAttributes(element: Element) {
  if (element.closest("[translate='no']")) return;
  for (const attribute of TRANSLATED_ATTRIBUTES) {
    const value = element.getAttribute(attribute);
    if (!value) continue;
    let states = attrState.get(element);
    if (!states) attrState.set(element, (states = new Map()));
    const known = states.get(attribute);
    if (currentLang !== "en") {
      if (known && known.shown === value && known.source !== value) element.setAttribute(attribute, known.source);
      continue;
    }
    if (known && known.shown === value) continue;
    const source = known && known.shown === value ? known.source : value;
    const translated = tr(source);
    states.set(attribute, { source, shown: translated });
    if (translated !== value) element.setAttribute(attribute, translated);
  }
}

function translateTree(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) {
    translateText(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const element = root as Element;
  if (SKIP_TAGS.has(element.tagName)) return;
  translateAttributes(element);
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) translateText(node as Text);
    else translateAttributes(node as Element);
    node = walker.nextNode();
  }
}

/** Går igenom hela dokumentet och tillämpar aktivt språk (används vid språkbyte). */
function retranslateDocument() {
  if (typeof document === "undefined") return;
  document.title = currentLang === "en" ? tr(titleSource ?? document.title) : (titleSource ?? document.title);
  translateTree(document.body);
}

let titleSource: string | null = null;

/** Startar översättningen av gränssnittet; observerar alltid så att språkbyte går utan omladdning. */
export function startTranslator() {
  if (typeof document === "undefined") return;
  document.documentElement.lang = currentLang;
  titleSource = document.title;
  if (currentLang === "en") document.title = tr(titleSource);
  if (currentLang === "en") translateTree(document.body);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") record.addedNodes.forEach((added) => translateTree(added));
      else if (record.type === "characterData") translateText(record.target as Text);
      else if (record.type === "attributes") translateAttributes(record.target as Element);
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATED_ATTRIBUTES,
  });
}
