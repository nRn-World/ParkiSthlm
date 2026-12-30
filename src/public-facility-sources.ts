// Publika pris- och adressuppgifter för anläggningar som stadens egna API
// inte täcker. Belopp antingen läses på anläggningens egen sida (12-19
// december 2026) eller hämtas ur Stockholms stads parkeringsdata på
// stockholmparkering.se (kontrollerat 2026-12-23) – inget pris är påhittat,
// och den som saknar publik taxa får fortfarande "Pris ej verifierat" med en
// förklaring som säger vilken källa som saknar uppgiften i stället för att
// se ut som saknad data.
import type { ParkingPlace } from "./data";

// Enkel spegelning av garage-känningen i App.tsx – modulen får inte importera
// från appfilen, så benämningen hålls här i stället.
function isGarageName(value: string | undefined): boolean {
  return /garage|garaget|p-hus|phus|parkeringhus|parkeringshus/i.test(value ?? "");
}

export const PUBLIC_SOURCES_CHECKED = "2026-12-23";

type PublicFacilitySource = {
  /** Matchar anläggningens namn i källan. */
  match?: RegExp;
  /** Matchar postens id exakt – används när namnet är flertydigt (samma namn på flera anläggningar). */
  ids?: string[];
  operator?: string;
  address?: string;
  area?: string;
  priceText?: string;
  /** Vad källan säger att anläggningen är – Hiltons egen sida: täckt garage. */
  kind?: ParkingPlace["kind"];
  ownCharge?: string;
  rateList?: string[];
  rateSource?: string;
  facilityUrl?: string;
  note?: string;
};

export const PUBLIC_FACILITY_SOURCES: PublicFacilitySource[] = [
  {
    // parkaden.se – Parkaden AB:s egen prisida (NK Parkering / Parkaden).
    match: /^p(arkaden|-hus parkaden)|^nk parkering$/i,
    ids: ["ocm-242591", "nobil-SWE_07222"],
    operator: "Parkaden AB",
    address: "Regeringsgatan 47-55",
    ownCharge: "26 kr/10 min",
    priceText: "26 kr/10 min (vardag 10-16) · max 620 kr/dygn",
    rateList: [
      "Vardag 10:00-16:00 26 kr/10 min",
      "Vardag övrig tid 22 kr/10 min",
      "Helg och helgdag 20 kr/10 min",
      "Kväll 19:00-24:00 80 kr/kväll",
      "Max 620 kr/dygn (en utfart)",
    ],
    rateSource: "Parkaden AB (parkaden.se)",
    facilityUrl: "https://www.parkaden.se/nk-parkering",
    note: "Pris enligt Parkaden AB:s publicerade prislista (hämtad 2026-12-19). Öppet alla dagar 06:00-24:00, fri höjd 2,20 m. Infart Regeringsgatan 47-55 och Malmskillnadsgatan 38.",
  },
  {
    // hilton.com – hotellets egen informationssida om garaget.
    match: /^hilton slussen$/i,
    operator: "Hilton Stockholm Slussen",
    address: "Guldgränd 8",
    area: "Södermalm",
    kind: "garage",
    ownCharge: "525 kr/dygn",
    priceText: "525 kr/dygn enligt Hilton",
    rateList: [
      "Gästparkering (self-parking) 525 kr/dygn",
      "1-3 timmar 200 kr",
      "3-6 timmar 400 kr",
      "6-9 timmar 600 kr",
      "24 timmar 900 kr",
    ],
    rateSource: "Hilton Stockholm Slussen (hilton.com)",
    facilityUrl: "https://www.hilton.com/en/hotels/stoslhi-hilton-stockholm-slussen/hotel-info/",
    note: "Parkering enligt Hilton Stockholm Slussen (hämtad 2026-12-19). Två publika belopp från samma källa: 525 kr/dygn för gästparkering (self-parking, täckt garage) och timstegen 200/400/600 kr för 1-3/3-6/6-9 timmar med 900 kr för hela 24 timmar – timsteget prissätter ett besök, dygnspriset en övernattning. Hotellets garage vid Guldgränd 8; adressen saknades i kartdatan. Skyltningen på platsen gäller alltid.",
  },
  {
    // helio.se – bara månadshyra för garageplats anges, ingen besökstaxa. Garagets gatuadress lämnas medvetet utan: källan anger både nr 14 och 16.
    match: /^helio slussen/i,
    operator: "Helio",
    area: "Slussen",
    priceText: "Månadshyra från 3 500 kr/månad ex moms",
    rateList: ["Garageplats Slussen: från 3 500 kr/månad ex moms (månadshyra, ingen besökstaxa)"],
    rateSource: "Helio",
    facilityUrl: "https://helio.se/sv/garageplats-stockholm/",
    note: "Helios garageplatssida (helio.se, kontrollerad 2026-12-23) anger bara månadshyra för en garageplats. Ingen besökstaxa anges där. Skyltningen på platsen gäller.",
  },
  {
    // Öppna data för P-hus Slussen finns inte i stadens förteckning.
    match: /^p-hus slussen$/i,
    operator: "Stockholm Parkering",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.stockholmparkering.se/",
    note: "Stockholm Parkering står som operatör i OpenStreetMap, men ingen besökstaxa för P-hus Slussen kunde verifieras (kontrollerad 2026-12-23): Stockholm Parkerings anläggningssida gick inte att läsa, och övriga källor är från 2016–2018 och säger att garaget varit stängt för ombyggnad. Adress saknas i källan. Kontrollera status och skylt på plats innan du kör dit.",
  },
  {
    // Gallerian, P-Hus (anläggning 100001) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Gallerian|Gallerian)$/i,
  // G4 (Smedjegatan-entrén) och OSM:n "Garage G4" är samma anläggning; båda
  // kandidaterna (Gallerian och Södra Gallerian) har samma taxa.
  ids: ["gallerian", "osm-node-504630049", "osm-node-512538843", "osm-node-512538844", "ocm-45917", "nobil-SWE_084492", "osm-way-78213522"],
  operator: "Stockholm Parkering",
  address: "Regeringsgatan 16 & 17",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–01:00",
    "Nattparkering 75 kr/natt – Alla dagar 01:00-08:00",
    "Dygnsparkering 425 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/100001/Gallerian%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 100001.",
  },
  {
    // Åsögaraget (anläggning 101546) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Åsögaraget)$/i,
  ids: ["ocm-45902", "nobil-SWE_02622"],
  operator: "Stockholm Parkering",
  address: "Blekingegatan 55",
  area: "Södermalm",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101546/Asogaraget",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101546.",
  },
  {
    // Riddarsporrengaraget (anläggning 101554) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Riddarsporrengaraget)$/i,
  ids: ["ocm-45934", "nobil-SWE_02125"],
  operator: "Stockholm Parkering",
  address: "Hagagatan 19",
  area: "Vasastan",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101554/Riddarsporrengaraget",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101554.",
  },
  {
    // Medborgarplatsen, P-Hus (anläggning 101663) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Medborgarplatsen)$/i,
  ids: ["medborgarplatsen", "osm-node-1546340730", "ocm-45909", "nobil-SWE_02128"],
  operator: "Stockholm Parkering",
  address: "Noe Arksfaret 1-3",
  area: "Södermalm",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 01:00-08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101663/Medborgarplatsen%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101663.",
  },
  {
    // Svärdfisken (anläggning 101667) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Svärdfisken)$/i,
  ids: ["osm-node-473552078"],
  operator: "Stockholm Parkering",
  address: "Olof Palmes Gata 11",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101667/Svardfisken",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101667.",
  },
  {
    // David Bagare, P-Hus (anläggning 101671) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:David Bagare|P-hus David Bagare - infart Brunnsgatan 10|P-hus David Bagare - infart David Bagares gata 5-7)$/i,
  ids: ["osm-node-410569490", "osm-node-6292770374", "ocm-242598", "ocm-242597", "nobil-SWE_04991"],
  operator: "Stockholm Parkering",
  address: "David Bagares Gata 5-7, Brunnsgatan 10",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 425 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101671/David-Bagare%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101671.",
  },
  {
    // Väderkvarnen (anläggning 101674) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Väderkvarnen|P-hus Väderkvarnen)$/i,
  ids: ["osm-node-475902849", "ocm-45927"],
  operator: "Stockholm Parkering",
  address: "Brunnsgatan 26",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 425 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101674/Vaderkvarnen",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101674.",
  },
  {
    // Brommaplan, P-Hus Infarts P (anläggning 101694) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Brommaplan)$/i,
  ids: ["ocm-45929"],
  operator: "Stockholm Parkering",
  address: "Klädesvägen 15",
  area: "Bromma",
  kind: "garage",
  priceText: "22 kr/tim",
  rateList: [
    "Besöksparkering 22 kr/tim – Alla dagar 00:00-24:00",
    "Infartsparkering 30 kr/till 24:00 – Alla dagar 05:00-09:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Besöksparkering MC 7 kr/tim – Alla dagar 00:00-24:00",
    "Infartsparkering MC 7 kr/till 24:00 – Alla dagar 05:00-09:00",
    "Kvällsparkering MC 25 kr/kväll – Alla dagar 18:00–24:00",
    "Nattparkering MC 25 kr/natt – Alla dagar 00:00–08:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101694/Brommaplan%2c-PHus-Infarts-P",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101694.",
  },
  {
    // Norra Latin, P-Hus (anläggning 101697) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Norra Latin|Norra Latin)$/i,
  ids: ["norra-latin", "osm-node-27582579", "ocm-45925"],
  operator: "Stockholm Parkering",
  address: "Olof Palmes Gata 28",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 425 kr/dygn – Alla dagar 00:00-24:00",
    "Besöksparkering MC 8 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 40 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101697/Norra-Latin%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101697.",
  },
  {
    // Viking P-Hus (anläggning 101710) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Viking|Viking P-Hus)$/i,
  ids: ["osm-way-158718660", "ocm-45908", "nobil-SWE_74597"],
  operator: "Stockholm Parkering",
  address: "Tegelvikshamnen (går ej att förboka p-plats)",
  area: "Södermalm",
  kind: "garage",
  priceText: "30 kr/tim",
  rateList: [
    "Besöksparkering b 30 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering 250 kr/26 timmar – Alla dagar 00:00-24:00",
    "Besöksparkering 50 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 15 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 75 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101710/Viking-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101710.",
  },
  {
    // Parkören (anläggning 101714) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Parkören)$/i,
  ids: ["osm-node-1391202762"],
  operator: "Stockholm Parkering",
  address: "Arenavägen 60",
  area: "Arenaområdet",
  kind: "garage",
  priceText: "30 kr/tim",
  rateList: [
    "Besöksparkering 30 kr/tim – Vardagar 00:00–18:00",
    "Besöksparkering 60 kr/till 18:00 – Vardagar 00:00–18:00",
    "Besöksparkering 55 kr/tim – Vardagar 18:00–24:00",
    "Besöksparkering 165 kr/till 24:00 – Vardagar 18:00–24:00",
    "Besöksparkering 55 kr/tim – Lö/sö/helgdag 00:00–24:00",
    "Besöksparkering 165 kr/till 24:00 – Lö/sö/helgdag 00:00–24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/101714/Parkoren",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 101714.",
  },
  {
    // Konserthusgaraget (anläggning 103523) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Konserthusgaraget)$/i,
  ids: ["osm-node-446162169", "ocm-45924"],
  operator: "Stockholm Parkering",
  address: "Sveavägen 17",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–01:00",
    "Nattparkering 75 kr/natt – Alla dagar 01:00-08:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103523/Konserthusgaraget",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103523.",
  },
  {
    // Rosenlund, P-Hus (anläggning 103574) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Rosenlund|P-hus Rosenlund)$/i,
  ids: ["osm-node-1637946852", "ocm-45903"],
  operator: "Stockholm Parkering",
  address: "Tideliusgatan 10-12",
  area: "Södermalm",
  kind: "garage",
  priceText: "30 kr/tim",
  rateList: [
    "Besöksparkering 30 kr/tim – Alla dagar 00:00-24:00",
    "Dygnsparkering 150 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103574/Rosenlund%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103574.",
  },
  {
    // Fleminggatan, P-Hus (anläggning 103617) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Fleminggatan|Fleminggatan P-hus)$/i,
  ids: ["ocm-45920", "nobil-SWE_078147"],
  operator: "Stockholm Parkering",
  address: "Carl Gustaf Lindstedts Gata 3",
  area: "Kungsholmen",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103617/Fleminggatan%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103617.",
  },
  {
    // Humlegården, P-Hus (anläggning 103636) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Humlegården|P-Hus Humlegården)$/i,
  ids: ["osm-node-372855234", "ocm-45932", "nobil-SWE_02407"],
  operator: "Stockholm Parkering",
  address: "Östermalmsgatan 48",
  area: "Östermalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvälls och nattparkering 150 kr/kväll – Alla dagar 19:00–08:00",
    "Dygnsparkering 425 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103636/Humlegarden%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103636.",
  },
  {
    // Norra Real, P-Hus (anläggning 103683) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Norra Real|P-hus Norra Real)$/i,
  ids: ["osm-node-538926651", "ocm-45933", "nobil-SWE_01304"],
  operator: "Stockholm Parkering",
  address: "Tulegatan 14-16, Roslagsgatan 1-3",
  area: "Norrmalm",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103683/Norra-Real%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103683.",
  },
  {
    // Alviks Torg, P-Hus (anläggning 103734) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Alviks Torg)$/i,
  ids: ["osm-node-2571793076"],
  operator: "Stockholm Parkering",
  address: "Gustavslundsvägen 30",
  area: "Alvik",
  kind: "garage",
  priceText: "20 kr/tim",
  rateList: [
    "Besöksparkering 15 kr/1:a timmen därefter – Mån-fre 00:00–24:00",
    "Besöksparkering 20 kr/tim – Mån-fre 00:00–24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Besöksparkering 0 kr/2 timmar därefter – Lör-sön/helgdag",
    "Besöksparkering 15 kr/tim – Lör-sön/helgdag",
    "Dygnsparkering 120 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103734/Alviks-Torg%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103734.",
  },
  {
    // Strandbergsgatan, P-Hus (anläggning 103849) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Parkeringshus Strandbergsgatan)$/i,
  ids: ["osm-way-1287200085"],
  operator: "Stockholm Parkering",
  address: "Strandbergsgatan 2",
  area: "Kungsholmen",
  kind: "garage",
  priceText: "50 kr/tim",
  rateList: [
    "Besöksparkering 50 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 8 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 40 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103849/Strandbergsgatan%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103849.",
  },
  {
    // Rådhusgaraget (anläggning 103871) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Rådhusgaraget|P-hus Rådhusgaraget)$/i,
  ids: ["radshusgaraget", "osm-node-309354471", "ocm-45918"],
  operator: "Stockholm Parkering",
  address: "Kungsholmsgatan 33",
  area: "Kungsholmen",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103871/Radhusgaraget",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 103871.",
  },
  {
    // S:t Eriksplan, P-hus (anläggning 104232) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus S:t Eriksplan)$/i,
  ids: ["ocm-45928", "nobil-SWE_02124"],
  operator: "Stockholm Parkering",
  address: "Torsgatan 31",
  area: "Vasastan",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104232/S-t-Eriksplan%2c-Phus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104232.",
  },
  {
    // Stigbergsgaraget (anläggning 104341) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Stigbergsgaraget)$/i,
  ids: ["osm-node-3635455158", "ocm-51203", "nobil-SWE_078544", "nobil-SWE_02885"],
  operator: "Stockholm Parkering",
  address: "Renstiernas Gata 5",
  area: "Södermalm",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104341/Stigbergsgaraget",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104341.",
  },
  {
    // Sjöstaden, P-Hus (anläggning 104352) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Sjöstaden|Sjöstaden, P-hus)$/i,
  ids: ["osm-node-5312527322", "ocm-156867", "nobil-SWE_02411"],
  operator: "Stockholm Parkering",
  address: "Skeppsmäklargatan 1",
  area: "Hammarby Sjöstad",
  kind: "garage",
  priceText: "30 kr/tim",
  rateList: [
    "Besöksparkering 30 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 200 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104352/Sjostaden%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104352.",
  },
  {
    // Kölnan P-Hus (anläggning 104374) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Kölnan|Kölnan P-hus)$/i,
  ids: ["osm-node-5312409262", "ocm-156866", "nobil-SWE_02410"],
  operator: "Stockholm Parkering",
  address: "Maltgatan 4",
  area: "Hammarby Sjöstad",
  kind: "garage",
  priceText: "36 kr/tim",
  rateList: [
    "Besöksparkering 36 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 200 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104374/Kolnan-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104374.",
  },
  {
    // Slottsbacken, P-Hus (anläggning 104424) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Slottsbacken|Slottsbacken P-hus)$/i,
  ids: ["osm-node-573400203", "ocm-97024"],
  operator: "Stockholm Parkering",
  address: "Slottsbacken",
  area: "Gamla Stan",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104424/Slottsbacken%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104424.",
  },
  {
    // Högalidsgaraget (anläggning 104447) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Högalidsgaraget)$/i,
  ids: ["osm-node-1550514253", "ocm-45910", "nobil-SWE_02408"],
  operator: "Stockholm Parkering",
  address: "Hornsbruksgatan, Lignagatan",
  area: "Södermalm",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Besöksparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104447/Hogalidsgaraget",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104447.",
  },
  {
    // Kungsbron P-Hus (anläggning 104482) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Kungsbron|P-hus Kungsbron|Kungsbron P-hus)$/i,
  ids: ["osm-node-471576169", "ocm-45921", "nobil-SWE_02122"],
  operator: "Stockholm Parkering",
  address: "Östra Järnvägsgatan 21",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Dygnsparkering 425 kr/dygn – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 1700 kr/5 dygn – Alla dagar 00:00-24:00",
    "Dygnsparkering 5100 kr/30 dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104482/Kungsbron-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104482.",
  },
  {
    // Vartofta P-Hus (anläggning 104483) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Vartofta|Vartofta P-Hus)$/i,
  ids: ["osm-node-1608974509", "ocm-45904", "nobil-SWE_02129"],
  operator: "Stockholm Parkering",
  address: "Västgötagatan 15",
  area: "Södermalm",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104483/Vartofta-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104483.",
  },
  {
    // Åkeshov, P-Hus (anläggning 104484) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Åkeshov)$/i,
  ids: ["ocm-45931", "nobil-SWE_02412"],
  operator: "Stockholm Parkering",
  address: "Bergslagsvägen 70",
  area: "Åkeshov",
  kind: "garage",
  priceText: "15 kr/tim",
  rateList: [
    "Besöksparkering 15 kr/tim – Alla dagar 00:00-24:00",
    "Infartsparkering 30 kr/till 24:00 – Alla dagar 05:00-09:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104484/Akeshov%2c-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104484.",
  },
  {
    // Loka Brunn Garage (anläggning 104534) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Loka Brunn)$/i,
  ids: ["osm-node-2712660952"],
  operator: "Stockholm Parkering",
  address: "Valentin Sabbats Gata 6",
  area: "Vasastan",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104534/Loka-Brunn-Garage",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104534.",
  },
  {
    // Arenagaraget (anläggning 104829) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Arenagaraget)$/i,
  ids: ["osm-node-1253828000", "osm-node-4880682304", "osm-node-4880682306", "ocm-45888", "nobil-SWE_02132"],
  operator: "Stockholm Parkering",
  address: "Arenaslingan 12",
  area: "Arenaområdet",
  kind: "garage",
  priceText: "30 kr/tim",
  rateList: [
    "Besöksparkering 30 kr/tim – Vardagar 00:00–18:00",
    "Besöksparkering 55 kr/tim – Vardagar 18:00–24:00",
    "Besöksparkering 55 kr/tim – Lö/sö/helgdag 00:00–24:00",
    "Besöksparkering MC 10 kr/tim – Vardagar 00:00–18:00",
    "Besöksparkering MC 20 kr/tim – Vardagar 18:00–24:00",
    "Besöksparkering MC 20 kr/tim – Lö/sö/helgdag 00:00–24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104829/Arenagaraget",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104829.",
  },
  {
    // Råcksta P-Hus (anläggning 104839) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Råcksta|Råcksta P-Hus)$/i,
  ids: ["ocm-47583", "nobil-SWE_081454"],
  operator: "Stockholm Parkering",
  address: "Jämtlandsgatan 119",
  area: "Vällingby",
  kind: "garage",
  priceText: "20 kr/tim",
  rateList: [
    "Infartsparkering 30 kr/till 24:00 – Alla dagar 05:00-09:00",
    "Besöksparkering 20 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 30 kr/kväll – Alla dagar 18:00–24:00",
    "Nattparkering 30 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 120 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104839/Racksta-PHus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104839.",
  },
  {
    // Hagastaden P-hus västra (anläggning 104851) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Hagastaden Västra|Hagastaden P-hus västra)$/i,
  ids: ["osm-node-11065648668", "ocm-238666", "nobil-SWE_13468"],
  operator: "Stockholm Parkering",
  address: "Ninni Kronbergs gata",
  area: "Vasastan",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering 180 kr/dag – Vardagar 08:00–18:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00",
    "Besöksparkering MC 8 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 40 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/104851/Hagastaden-Phus-vastra",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 104851.",
  },
  {
    // Konradsberg garage (anläggning 105090) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Konradsberg Garage)$/i,
  ids: ["nobil-SWE_74553"],
  operator: "Stockholm Parkering",
  address: "Rålambsvägen 32",
  area: "Kungsholmen",
  kind: "garage",
  priceText: "25 kr/tim",
  rateList: [
    "Besöksparkering 25 kr/tim – Alla dagar 00:00-24:00",
    "Dygnsparkering 130 kr/dygn – Alla dagar 00:00-24:00",
    "Besöksparkering MC 10 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 45 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/105090/Konradsberg-garage",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 105090.",
  },
  {
    // Klockelund P-hus (anläggning 105191) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Klockelund)$/i,
  ids: ["osm-way-1334574633"],
  operator: "Stockholm Parkering",
  address: "Perstorpsvägen 125",
  area: "Farsta",
  kind: "garage",
  priceText: "18 kr/tim",
  rateList: [
    "Besöksparkering 18 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering 60 kr/till 18:00 – Vardagar 06:00–18:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/105191/Klockelund-Phus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 105191.",
  },
  {
    // Hagastaden P-hus, mitt (anläggning 105243) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Hagastaden Mitt|Hagastaden P-hus)$/i,
  ids: ["osm-node-11557162616", "ocm-238667", "nobil-SWE_13492"],
  operator: "Stockholm Parkering",
  address: "Dalagatan 71",
  area: "Vasastan",
  kind: "garage",
  priceText: "60 kr/tim",
  rateList: [
    "Besöksparkering 60 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering 180 kr/dag – Vardagar 08:00–18:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–24:00",
    "Nattparkering 75 kr/natt – Alla dagar 00:00–08:00",
    "Dygnsparkering 295 kr/dygn – Alla dagar 00:00-24:00",
    "Besöksparkering MC 8 kr/tim – Alla dagar 00:00-24:00",
    "Besöksparkering MC 40 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/105243/Hagastaden-Phus%2c-mitt",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 105243.",
  },
  {
    // Älvsjöstaden P-hus (anläggning 105301) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:P-hus Älvsjöstaden|Älvsjöstaden P-hus)$/i,
  ids: ["osm-way-1268319593", "nobil-SWE_25075"],
  operator: "Stockholm Parkering",
  address: "Klockhusgränd 22",
  area: "Älvsjö",
  kind: "garage",
  priceText: "20 kr/tim",
  rateList: [
    "Besöksparkering 20 kr/tim – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/105301/Alvsjostaden-Phus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 105301.",
  },
  {
    // Södra Gallerian, P-hus (anläggning 105321) – besökstaxa ur stadens parkeringsdata.
  match: /^(?:Södra Gallerian, P-hus)$/i,
  ids: ["ocm-261651", "nobil-SWE_14164"],
  operator: "Stockholm Parkering",
  address: "Herkulesgatan 16",
  area: "Norrmalm",
  kind: "garage",
  priceText: "95 kr/tim",
  rateList: [
    "Besöksparkering 95 kr/tim – Alla dagar 00:00-24:00",
    "Kvällsparkering 75 kr/kväll – Alla dagar 19:00–01:00",
    "Nattparkering 75 kr/natt – Alla dagar 01:00-08:00",
    "Dygnsparkering 425 kr/dygn – Alla dagar 00:00-24:00"
  ],
  rateSource: "Stockholm Parkering",
  facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/105321/Sodra-Gallerian%2c-Phus",
  note: "Pris enligt Stockholm Parkering (Stockholms stad), anläggning 105321.",
  },
  {
    // Grevgaraget – stockholmparkering.se/anlaggningar/104296 (hämtad 2026-12-23).
    // Anläggningen hyrs ut, ingen besökstaxa publiceras.
    ids: ["api-104296"],
    operator: "Stockholm Parkering",
    note: "Stockholm Parkering hyr ut anläggningen (4085 kr/månad, lång kö) och publicerar ingen besökstaxa – anläggningssidan visar bara hyrespriser (kontrollerad 2026-12-23).",
  },
  {
    // Tulegaraget – stockholmparkering.se/anlaggningar/103857 (hämtad 2026-12-23).
    ids: ["api-103857"],
    operator: "Stockholm Parkering",
    note: "Stockholm Parkering hyr ut anläggningen (3100 kr/månad, lång kö) och publicerar ingen besökstaxa – anläggningssidan visar bara hyrespriser (kontrollerad 2026-12-23).",
  },
  {
    // Årstadalsfaret – stockholmparkering.se/anlaggningar/105101 (hämtad 2026-12-23).
    ids: ["api-105101"],
    operator: "Stockholm Parkering",
    note: "Stockholm Parkering publicerar ingen besökstaxa för anläggningen – sidan visar endast hyra av cykelplatser (kontrollerad 2026-12-23).",
  },
  {
    // Hjärnegaraget – stockholmparkering.se/anlaggningar/104736 (hämtad 2026-12-23).
    ids: ["api-104736"],
    operator: "Stockholm Parkering",
    note: "Förhyrt garage (3620 kr/månad, lång kö) med laddning 2,9 kr/kWh dagtid och 2,5 kr/kWh nattid för hyrda platser – ingen besökstaxa publiceras (kontrollerad 2026-12-23).",
  },
  {
    // Södermälarstrandsgaraget – stockholmparkering.se/anlaggningar/103572 (hämtad 2026-12-23).
    ids: ["api-103572"],
    operator: "Stockholm Parkering",
    note: "Förhyrt garage (2725 kr/månad, normal kö) med laddning 2,9 kr/kWh dagtid och 2,5 kr/kWh nattid för hyrda platser – ingen besökstaxa publiceras (kontrollerad 2026-12-23).",
  },
  {
    // Franska Bukten – stockholmparkering.se/anlaggningar/201618 (hämtad 2026-12-23).
    ids: ["api-201618"],
    operator: "Stockholm Parkering",
    note: "15 besöksplatser öppna alla dagar, betala med app (områdeskod 325) – Stockholm Parkering publicerar ingen taxa på anläggningssidan (kontrollerad 2026-12-23). Skyltningen på plats gäller.",
  },
  {
    // Mariedal 1 – stockholmparkering.se/anlaggningar/205315 (hämtad 2026-12-23).
    ids: ["api-205315"],
    operator: "Stockholm Parkering",
    note: "Endast en besöksplats (för rörelsehindrade) och inget publicerat pris – hyra 2034 kr/månad. Stockholm Parkering publicerar ingen besökstaxa (kontrollerad 2026-12-23).",
  },
  {
    // parkaden.se – Continentalgaragets egen prisida (samma bolag som Parkaden).
    match: /^continentalgaraget$/i,
    ids: ["osm-node-469866404", "ocm-242584", "nobil-SWE_07223"],
    operator: "Parkaden AB",
    address: "Mäster Samuelsgatan 69",
    ownCharge: "22 kr/10 min",
    priceText: "22 kr/10 min alla dagar · kväll 19-24 80 kr · max 620 kr/dygn",
    rateList: [
      "Alla dagar inkl. sön/helgdag 22 kr/10 min",
      "Kväll 19:00-24:00 80 kr/kväll",
      "Max 620 kr per dygn (en utfart)",
    ],
    rateSource: "Parkaden AB (parkaden.se)",
    facilityUrl: "https://www.parkaden.se/continentalgaraget",
    note: "Pris enligt Continentalgaragets publicerade prislista (kontrollerad 2026-12-23). Öppet alla dagar 05:00-24:00, fri höjd 1,95 m, kapacitet 435 bilar. Infart Mäster Samuelsgatan 69. Bomsystem; uppladdning av elbil ingår i ordinarie taxa.",
  },
  {
    // aimopark.se – Aimo Park (fd. Q-Park) publicerar zonpriser per garage.
    match: /^citygaraget$|^q-park citygaraget$/i,
    ids: ["ocm-103083", "nobil-SWE_70671"],
    operator: "Aimo Park",
    address: "Mäster Samuelsgatan 61",
    ownCharge: "56 kr/30 min",
    priceText: "56 kr/30 min · 65 kr/30 min vardag 10-14 · 25 kr/30 min kväll 17-23 · 620 kr/dygn",
    rateList: [
      "Mån-fre 10:00-14:00 65 kr per påbörjad 30 min",
      "Kväll 17:00-23:00 25 kr per påbörjad 30 min",
      "Övrig tid 56 kr per påbörjad 30 min",
      "24 h 620 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/citygaraget/",
    note: "Zonkod 3436. Öppet alla dagar 06:00-23:00, utfart dygnet runt. 337 platser, fri höjd 2,0 m. Veckohelg 620 kr från fredag 12:00 till måndag 09:00 (erbjudande i Aimo-appen).",
  },
  {
    match: /^(?:p-hus )?fältöversten(?: p-hus)?$/i,
    ids: ["hub-faltoversten"],
    operator: "Aimo Park",
    address: "Värtavägen 1-9",
    ownCharge: "63 kr/30 min",
    priceText: "63 kr/30 min · 68 kr/30 min vardag 10-14 · 645 kr/dygn",
    rateList: [
      "Alla dagar 00-24 63 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 68 kr per påbörjad 30 min",
      "24 h 645 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/p-hus-faltoversten/",
    note: "Zonkod 3166. Öppet alla dagar 06:00-23:00. 310 platser, fri höjd 2,1 m, värm garage. Direkt uppgång till Fältöversten och Karlaplan.",
  },
  {
    match: /^brahegatan 10(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Brahegatan 10",
    ownCharge: "63 kr/30 min",
    priceText: "63 kr/30 min · 68 kr/30 min vardag 10-14 · 645 kr/dygn",
    rateList: [
      "Mån-fre 10:00-14:00 68 kr per påbörjad 30 min",
      "Övrig tid 63 kr per påbörjad 30 min",
      "24 h 645 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/brahegatan-10-garage/",
    note: "Zonkod 3881. Öppet alla dagar 06:00-23:00. 29 platser, fri höjd 2,0 m.",
  },
  {
    match: /^(?:garage |p-hus )?rådmansgatan(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Saltmätargatan 20",
    ownCharge: "60 kr/30 min",
    priceText: "60 kr/30 min · 65 kr/30 min vardag 10-14 · 650 kr/dygn",
    rateList: [
      "Mån-fre 10:00-14:00 65 kr per påbörjad 30 min",
      "Övrig tid 60 kr per påbörjad 30 min",
      "24 h 650 kr",
      "Helg (fre 12 - mån 09) 650 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/radmansgatan-garage/",
    note: "Zonkod 3990. Öppet alla dagar 06:00-22:00. 62 platser, fri höjd 1,95 m, värm garage.",
  },
  {
    // parkman.nu – Parkmans egen anläggningssida för Drottninggaraget.
    match: /^drottninggaraget$/i,
    operator: "Parkman",
    address: "Rådmansgatan 63",
    ownCharge: "55 kr/30 min",
    priceText: "55 kr/30 min · 550 kr/dygn",
    rateList: [
      "Alla dagar 55 kr per påbörjad halvtimme",
      "Maxtaxa per dygn 550 kr",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/drottninggaraget/",
    note: "Öppet alla dagar 05:00-21:00, utfart möjlig efter 21:00. 300 platser, fri höjd 2,0 m. Betalning med Autopay eller EasyPark.",
  },
  {
    match: /^odenplansgaraget$/i,
    operator: "Parkman",
    address: "Gyldéngatan 8",
    ownCharge: "55 kr/30 min",
    priceText: "55 kr/30 min · 550 kr/dygn",
    rateList: [
      "Alla dagar 55 kr per påbörjad halvtimme",
      "Maxtaxa per dygn 550 kr",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/odenplansgaraget/",
    note: "Zonkod 7643. Öppet alla dagar 05:00-23:00. 306 platser, fri höjd 2,1 m. Biltvätt i anslutning.",
  },
  {
    match: /^sheratongaraget$/i,
    operator: "Parkman",
    address: "Vasagatan 2",
    ownCharge: "60 kr/30 min",
    priceText: "60 kr/30 min · 550 kr/dygn",
    rateList: [
      "Alla dagar 60 kr per påbörjad halvtimme",
      "Maxtaxa per dygn 550 kr",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/sheratongaraget/",
    note: "Zonkod 7641. Öppet alla dagar 05:00-23:00. 210 platser, fri höjd 2,1 m. Biluthyrning i huset.",
  },
  {
    match: /^allég?araget$/i,
    operator: "Parkman",
    address: "Hammarby Kajgata 10",
    ownCharge: "35 kr/30 min",
    priceText: "35 kr/30 min · 350 kr/dygn",
    rateList: [
      "Alla dagar 35 kr per påbörjad halvtimme",
      "Maxtaxa per dygn under 24 h 350 kr",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/allegaraget/",
    note: "Zonkod 7649. Öppet alla dagar 05:00-23:00. 270 platser, fri höjd 1,9 m. Betalning med Autopay eller Parkster.",
  },
  {
    match: /^herrjärva$/i,
    operator: "Parkman",
    address: "Herrjärva Torg 4",
    ownCharge: "15 kr/30 min",
    priceText: "15 kr/30 min · 180 kr/dygn",
    rateList: [
      "Alla dagar 15 kr per påbörjad halvtimme",
      "Maxtaxa per dygn under 24 h 180 kr",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/herrjarva/",
    note: "Zonkod 7621. Öppet alla dagar 05:00-21:00. 168 platser, fri höjd 2,1 m. Betalning med Autopay eller EasyPark.",
  },
  {
    // parkman.nu – Vällingby Centrum (Nrep) driver Solurs- och Åregaraget sedan oktober 2024.
    match: /^(?:vällingby centrum garage \(solurs- & åregaraget\)|solurs- och åregaraget|solursgaraget|åregaraget)$/i,
    operator: "Parkman",
    address: "Ångermannagatan 134 / Årevägen 12",
    ownCharge: "20 kr/30 min",
    priceText: "20 kr/30 min efter 3 h gratis · 250 kr/dygn",
    rateList: [
      "3 timmar fri parkering per dag, gemensamt i Solurs- och Åregaraget",
      "Därefter 20 kr per påbörjad halvtimme",
      "Maxtaxa per dygn 250 kr",
      "Utomhus: 1 timme fri per dag, därefter 20 kr per påbörjad halvtimme",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/vallingby-centrum/",
    note: "Solurs- och Åregaraget öppna alla dagar 06:00-24:00. Solursgaraget 621 platser (fri höjd 2,2 m), Åregaraget 733 platser (2,35 m). Betalning med Autopay (kamera vid in- och utfart).",
  },
  {
    match: /^westfield mall of scandinavia p-hus$/i,
    ids: ["hub-mall-of-scandinavia"],
    operator: "Parkman",
    address: "Stjärntorget 2",
    ownCharge: "35 kr/30 min",
    priceText: "1 h gratis per dag, därefter 35 kr/30 min · 550 kr/dygn",
    rateList: [
      "Första timmen gratis per dag",
      "Därefter 35 kr per påbörjad 30 min",
      "Maxtaxa per dygn under 24 h 550 kr",
      "Westfield Club: 4 timmar gratis vid första besöket",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/westfield-mall-of-scandinavia/",
    note: "Öppet alla dagar 06:00-24:00. 3900 platser, fri höjd 2,3 m (plan 0: 2,1 m), 159 laddplatser. Kamerabaserad betalning (Autopay).",
  },
  {
    match: /^(?:westfield )?täby centrum p-hus$|^täby c(?:$|\s)|^täby centrum (?:södra|norra) garaget/i,
    ids: ["hub-taby-centrum", "ocm-261665", "nobil-SWE_30157", "nobil-SWE_30158"],
    operator: "Parkman",
    address: "Stora Marknadsvägen 15",
    ownCharge: "20 kr/30 min",
    priceText: "1 h gratis per dag, därefter 20 kr/30 min · 350 kr/dygn",
    rateList: [
      "Första timmen gratis per dag",
      "Därefter 20 kr per påbörjad 30 min",
      "Maxtaxa per dygn under 24 h 350 kr",
      "Westfield Club: 4 timmar gratis per dag",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/taby-centrum/",
    note: "Södra garaget öppet 06:00-22:00, Norra garaget dygnet runt. 2500 platser, fri höjd 2,1 m (Södra) / 2,3 m (Norra). Kamerabaserad betalning (Autopay).",
  },
  {
    match: /^globen shopping (?:garage|p-hus)$|^globen garaget|^p-hus globen$|^globengaraget/i,
    ids: ["hub-globen-tele2"],
    operator: "Parkman",
    address: "Arenavägen 49",
    ownCharge: "35 kr/30 min",
    priceText: "1 h gratis per dag, därefter 35 kr/30 min · 350 kr/dygn",
    rateList: [
      "Första timmen gratis per dag",
      "Därefter 35 kr per påbörjad halvtimme",
      "Maxtaxa per dygn under 24 h 350 kr",
      "Globen Shopping Parkeringsklubb: 2 timmar gratis per dag",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/globen-shopping/",
    note: "Infart 05:30-22:30. 1000 platser, fri höjd 2,1 m, zonkod 7548, 16 laddplatser. Kamerabaserad betalning (Autopay).",
  },
  {
    // aimopark.se – Skärholmen Centrum (SKHLM) körs av Aimo Park; skhlm.se bekräftar 3 fria timmar.
    match: /^skärholmen centrum \(skhlm\) p-hus$/i,
    ids: ["hub-skarholmen-skhlm"],
    operator: "Aimo Park",
    address: "Skärholmsvägen",
    ownCharge: "11 kr/tim",
    priceText: "3 h gratis, därefter 11 kr/tim",
    rateList: [
      "3 timmar fri parkering per dag (p-skiva eller Aimo-app)",
      "Därefter 11 kr per påbörjad timme",
      "Övrig tid parkering förbjuden (garaget stängt 23-05)",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/skarholmen/skarholmen-centrum-p-hus/",
    note: "Zonkod 3444. Öppet alla dagar 05:00-23:00. 3300 platser, fri höjd 2,2 m. Snabbladdning och anpassade platser finns.",
  },
  {
    match: /^tensta centrum p-hus \/ garage$/i,
    ids: ["hub-tensta-centrum-garage"],
    operator: "Svea P Service",
    address: "Tenstagången 20",
    ownCharge: "10 kr/tim",
    priceText: "2 h gratis (kvitto eller p-skiva), därefter 10 kr/tim",
    rateList: [
      "2 timmar fri parkering per dag (kvitto eller p-skiva)",
      "Därefter 10 kr per påbörjad timme",
    ],
    rateSource: "Tensta Centrum (tenstacentrum.com)",
    facilityUrl: "https://tenstacentrum.com/parkering",
    note: "Garaget öppet alla dagar 05:30-20:00. Operatör enligt centrumets sida: Svea P Service AB.",
  },
  {
    match: /^bromma blocks(?: parkering)?$/i,
    ids: ["hub-bromma-blocks"],
    operator: "Securitas",
    address: "Ulvsundavägen 185",
    ownCharge: "20 kr/15 min",
    priceText: "3 h gratis per dag, därefter 20 kr/15 min · 400 kr/dygn",
    rateList: [
      "3 timmar fri parkering per dag (kamerabaserat)",
      "Därefter 20 kr per påbörjad kvart",
      "Maxtaxa per dygn 400 kr",
    ],
    rateSource: "Bromma Blocks (brommablocks.se)",
    facilityUrl: "https://brommablocks.se/nyckelord/parkering/",
    note: "Över 2000 platser, fri höjd 2,40 m. Efterskottsbetalning via kamera (Autopay eller faktura via Riverty). Snabbladdare 400 kW.",
  },
  {
    match: /^solna centrum(?: p-hus)?$/i,
    ids: ["hub-solna-centrum"],
    operator: "Parkman",
    address: "Solna Torg 13",
    ownCharge: "25 kr/tim",
    priceText: "2 h gratis vardagar (3 h helg), därefter 25 kr/tim",
    rateList: [
      "Vardagar: 2 timmar fri parkering per dag",
      "Helger: 3 timmar fri parkering per dag",
      "Därefter 25 kr per påbörjad timme",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/solna-centrum/",
    note: "Utomhusparkering 00:00-24:00, inomhus 07:00-21:00. 540 platser, fri höjd 2,1 m. Kamerabaserad betalning (Autopay).",
  },
  {
    match: /^sollentuna centrum (?:p-hus|parkering)$/i,
    ids: ["hub-sollentuna-centrum", "osm-node-760434043"],
    operator: "Parkman",
    address: "Sollentunavägen 163",
    ownCharge: "20 kr/30 min",
    priceText: "2 h gratis vardagar (helger fritt), därefter 20 kr/30 min · 250 kr/dygn",
    rateList: [
      "Vardagar: 2 timmar fri parkering per dag",
      "Lördagar och söndagar: fri parkering (ej röda helgdagar)",
      "Därefter 20 kr per påbörjad halvtimme",
      "Maxtaxa per dygn 250 kr",
      "Kundklubb: 4 timmar fri parkering per dag",
    ],
    rateSource: "Parkman (parkman.nu)",
    facilityUrl: "https://parkman.nu/parking/sollentuna-centrum/",
    note: "Zonkod 5233. Öppet mån-fre 06:00-22:00, lör-sön 07:00-22:00. 1500 platser, fri höjd 2,1 m. Kamerabaserad betalning (Autopay).",
  },
  {
    match: /^brahegatan 2(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Brahegatan 2",
    ownCharge: "63 kr/30 min",
    priceText: "63 kr/30 min · 68 kr/30 min vardag 10-14 · 645 kr/dygn",
    rateList: [
      "Vardagar 10:00-14:00 68 kr per påbörjad 30 min",
      "Övrig tid 63 kr per påbörjad 30 min",
      "24 h 645 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/brahegatan-2-garage/",
    note: "Zonkod 3316, övre plan. Öppet alla dagar 07:00-22:00. 41 platser, fri höjd 1,9 m. Laddning finns.",
  },
  {
    match: /^grevgatan 38(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Grevgatan 38",
    ownCharge: "60 kr/30 min",
    priceText: "60 kr/30 min · 69 kr/30 min vardag 10-14 · 650 kr/dygn",
    rateList: [
      "Mån-fre 10:00-14:00 69 kr per påbörjad 30 min",
      "Övrig tid 60 kr per påbörjad 30 min",
      "24 h 650 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/grevgatan-38-garage/",
    note: "Zonkod 3203. Öppet alla dagar 06:00-21:00. 44 platser, fri höjd 2,15 m.",
  },
  {
    match: /^sibyllegatan 12(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Sibyllegatan 12",
    ownCharge: "63 kr/30 min",
    priceText: "63 kr/30 min · 68 kr/30 min vardag 10-14 · 645 kr/dygn",
    rateList: [
      "Vardagar 10:00-14:00 68 kr per påbörjad 30 min",
      "Övrig tid 63 kr per påbörjad 30 min",
      "24 h 645 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/sibyllegatan-12-garage/",
    note: "Zonkod 3317. Endast korttidsparkering. Öppet mån-fre 06:00-22:00, lör-sön 08:00-22:00. 32 platser, fri höjd 3,15 m.",
  },
  {
    ids: ["osm-node-1486022004"],
    operator: "Aimo Park",
    address: "Birger Jarlsgatan 51",
    ownCharge: "63 kr/30 min",
    priceText: "63 kr/30 min · 69 kr/30 min vardag 10-14 · 650 kr/dygn",
    rateList: [
      "Vardagar 10:00-14:00 69 kr per påbörjad 30 min",
      "Övrig tid 63 kr per påbörjad 30 min",
      "24 h 650 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/birger-jarlsgatan-51-garage/",
    note: "Zonkod 3327, övre plan. Öppet alla dagar 07:00-23:00. 119 platser (varav 19 laddplatser), fri höjd 2,1 m, värm garage.",
  },
  {
    match: /^regeringsgatan( 109)?(?:, garage(?: övre plan)?)?$/i,
    operator: "Aimo Park",
    address: "Regeringsgatan 109",
    ownCharge: "62 kr/30 min",
    priceText: "62 kr/30 min · 70 kr/30 min vardag 10-14 · 650 kr/dygn",
    rateList: [
      "Alla dagar 00-24 62 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 70 kr per påbörjad 30 min",
      "24 h 650 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/regeringsgatan-109-garage/",
    note: "Zonkod 3510, garage övre plan. Öppet alla dagar 07:00-23:00. 250 platser (varav 29 laddplatser), fri höjd 2,3 m, värm garage. DC-laddning upp till 140 kW; parkeringen är gratis medan laddningen pågår.",
  },
  {
    match: /^torsgatan 12(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Kammakargatan 74 / Torsgatan 12",
    ownCharge: "41 kr/30 min",
    priceText: "41 kr/30 min · 450 kr/dygn",
    rateList: [
      "Alla dagar 00-24 41 kr per påbörjad 30 min",
      "24 h 450 kr",
      "Max parkeringstid 24 h",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/kammakargatan-74--torsgatan-12-garage2/",
    note: "Zonkod 3332, Torsgatan 12 garage. Öppet alla dagar 06:00-21:00. 147 platser (varav 21 laddplatser), fri höjd 2,0 m, värm garage.",
  },
  {
    match: /^wallingatan 10(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Wallingatan 10",
    ownCharge: "58 kr/30 min",
    priceText: "58 kr/30 min · 64 kr/30 min vardag 10-14 · 650 kr/dygn",
    rateList: [
      "Alla dagar 00-24 58 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 64 kr per påbörjad 30 min",
      "24 h 650 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/wallingatan-10-garage/",
    note: "Zonkod 3319. Öppet alla dagar 06:00-22:00. 29 platser, fri höjd 2,1 m. Max parkeringstid 7 dygn.",
  },
  {
    match: /^fleminggatan 3(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Fleminggatan 3",
    ownCharge: "52 kr/30 min",
    priceText: "52 kr/30 min · 58 kr/30 min vardag 10-14 · 550 kr/dygn",
    rateList: [
      "Mån-fre 10:00-14:00 58 kr per påbörjad 30 min",
      "Övrig tid 52 kr per påbörjad 30 min",
      "24 h 550 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/fleminggatan-3/",
    note: "Zonkod 3513. Öppet alla dagar 06:00-21:00. 77 platser, fri höjd 2,2 m, värm garage, laddning finns.",
  },
  {
    match: /^surbrunnsgatan( 55)?(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Surbrunnsgatan 55",
    ownCharge: "55 kr/30 min",
    priceText: "55 kr/30 min · 60 kr/30 min vardag 10-14 · 575 kr/dygn",
    rateList: [
      "Alla dagar 00-24 55 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 60 kr per påbörjad 30 min",
      "24 h 575 kr",
      "Max parkeringstid 24 h",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/surbrunnsgatan-55-garage/",
    note: "Zonkod 3321, övre plan. Öppet mån-fre 06:00-22:00, lör-sön 08:00-22:00. 84 platser, fri höjd 2,1 m.",
  },
  {
    match: /^tomtebogatan 1(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Tomtebogatan 1",
    ownCharge: "54 kr/30 min",
    priceText: "54 kr/30 min · 60 kr/30 min vardag 10-14 · 550 kr/dygn",
    rateList: [
      "Alla dagar 00-24 54 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 60 kr per påbörjad 30 min",
      "24 h 550 kr",
      "Max parkeringstid 24 h",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/tomtebogatan-1-garage/",
    note: "Zonkod 3320. Öppet alla dagar 06:00-22:00. 215 platser, fri höjd 2,1 m, laddning finns.",
  },
  {
    match: /^s:t eriksgatan 81(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Sankt Eriksgatan 81",
    ownCharge: "54 kr/30 min",
    priceText: "54 kr/30 min · 60 kr/30 min vardag 10-14 · 550 kr/dygn",
    rateList: [
      "Mån-fre 10:00-14:00 60 kr per påbörjad 30 min",
      "Övrig tid 54 kr per påbörjad 30 min",
      "24 h 550 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/st-eriksgatan-81-garage/",
    note: "Zonkod 3290, yttre del. Öppet alla dagar 07:00-21:00. 330 platser, fri höjd 1,95 m, värm garage.",
  },
  {
    // Stockholms stads egen anläggningssida (fn 103617) – samma P-hus som OSM:n
    // "P-hus Flemingsgatan" vid Carl Gustaf Lindstedts gata 3.
    ids: ["osm-node-313789891"],
    operator: "Stockholms Stads Parkerings AB",
    address: "Carl Gustaf Lindstedts gata 3",
    ownCharge: "60 kr/tim",
    priceText: "60 kr/tim",
    rateList: ["60 kr per timme"],
    rateSource: "Stockholms stad (stockholmparkering.se)",
    facilityUrl: "https://www.stockholmparkering.se/hitta-oss-pa-kartan/103617/Fleminggatan%2c-PHus",
    note: "Anläggningen heter i stadens data Fleminggatan, P-Hus (områdeskod Kungsholmen). Samma pris gäller i OSM:s post P-hus Flemingsgatan.",
  },
  {
    match: /^luntmakargatan 46(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Luntmakargatan 46",
    ownCharge: "60 kr/30 min",
    priceText: "60 kr/30 min · 65 kr/30 min vardag 10-14 · 650 kr/dygn",
    rateList: [
      "Alla dagar 00-24 60 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 65 kr per påbörjad 30 min",
      "24 h 650 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/luntmakargatan-46/",
    note: "Zonkod 3314. Öppet alla dagar 06:00-22:00.",
  },
  {
    match: /^luntmakargatan 51(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Luntmakargatan 51",
    ownCharge: "60 kr/30 min",
    priceText: "60 kr/30 min · 65 kr/30 min vardag 10-14 · 650 kr/dygn",
    rateList: [
      "Vardagar 10:00-14:00 65 kr per påbörjad 30 min",
      "Övrig tid 60 kr per påbörjad 30 min",
      "24 h 650 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/luntmakargatan-51/",
    note: "Zonkod 3318. Öppet alla dagar 06:00-22:00.",
  },
  {
    match: /^västermalm(?: garage)?$/i,
    operator: "Aimo Park",
    address: "Alströmergatan 1",
    ownCharge: "55 kr/30 min",
    priceText: "55 kr/30 min · 60 kr/30 min vardag 10-14 · 575 kr/dygn",
    rateList: [
      "Alla dagar 00-24 55 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 60 kr per påbörjad 30 min",
      "24 h 575 kr",
      "Max parkeringstid 24 h",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/vastermalm-garage/",
    note: "Zonkod 3483, Västermalm garage vid Västermalmsgallerian på Kungsholmen. Öppet alla dagar IN 07:00-22:00, UT 00-24. 139 platser, fri höjd 2,1 m, ej uppvärmd. Serviceavgift kan tillkomma.",
  },
  {
    match: /^(?:p-hus )?hötorget$/i,
    operator: "Aimo Park",
    address: "Sveavägen 17 / Slöjdgatan 12",
    ownCharge: "55 kr/tim",
    priceText: "55 kr/tim · maxtaxa 400 kr/dygn",
    rateList: [
      "Besöksparkering 55 kr per timme, alla dagar",
      "Maxtaxa 400 kr per dygn",
    ],
    rateSource: "Parkando (Hötorgsgaraget) och Vasakronan",
    facilityUrl: "https://parkando.se/h%C3%B6torgsgaraget",
    note: "Hötorgsgaraget under Hötorget, infart från Sveavägen 17 och Slöjdgatan 12. Öppet mån-lör 06:00-23:00, sön 08:00-23:00; utfart dygnet runt. Bommar av Aimo Park, betala med EasyPark, Parkster eller sms. Laddning via EpSpot. Rör inte Konserthusgaraget (egen taxa, se stadens anläggningssida).",
  },
  {
    match: /^(?:ringen centrumgarage|ringen|p-hus ringen(?:,.*)?)$/i,
    operator: "Aimo Park",
    address: "Götgatan 98",
    ownCharge: "50 kr/30 min",
    priceText: "50 kr/30 min · 55 kr/30 min vardag 10-14 · 520 kr/dygn",
    rateList: [
      "Alla dagar 00-24 50 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 55 kr per påbörjad 30 min",
      "24 h 520 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/p-hus-ringen/",
    note: "Zonkod 3258, övre plan (kortid). Infart Götgatan 98 vid Systembolaget. Öppet alla dagar IN 06:30-22:00, UT 06:30-23:30. 252 platser på övre plan (varav 24 laddplatser), fri höjd 2,1 m. Nedre plan är abonnemangsparkering. Ringencentrum.se anger 32 kr per 30 minuter (sidan uppdaterad april 2026) – Aimo Parks aktuella anläggningssida gäller.",
  },
  {
    match: /^(?:aimo park oxtorgsgaraget stockholm|p-hus oxtorget|oxtorget(?:, garage)?)$/i,
    operator: "Aimo Park",
    address: "Oxtorgsgatan 7",
    ownCharge: "59 kr/30 min",
    priceText: "59 kr/30 min · 65 kr/30 min vardag 10-14 · 600 kr/dygn",
    rateList: [
      "Mån-sön 00-24 59 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 65 kr per påbörjad 30 min",
      "Max kostnad per dygn 600 kr",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/oxtorget-garage/",
    note: "Oxtorget garage, Oxtorgsgatan 7. Öppet mån-sön IN 06:00-22:00, UT 00-24. 326 platser, fri höjd 2,1 m, uppvärmd.16 laddplatser på övre plan. Pris inkl moms.",
  },
  {
    match: /^(?:norra bantorget|p-hus norra bantorget)$/i,
    operator: "Stockholms Stads Parkerings AB",
    address: "Torsgatan 1 / Östra Järnvägsgatan 35",
    ownCharge: "95 kr/tim",
    priceText: "95 kr/tim · 425 kr/24 h",
    rateList: [
      "Besöksparkering 95 kr per timme, alla dagar 00-24",
      "Kväll19-24:75 kr",
      "Natt00-08:75 kr",
      "24 h425 kr",
    ],
    rateSource: "Stockholms stad (stockholmparkering.se)",
    facilityUrl: "https://www.stockholmparkering.se/anlaggningar/104511/Norra-Bantorget,-PHus",
    note: "P-hus Norra Bantorget under Clarion Sign, områdeskod288. Öppet alla dagar06:00-24:00. Betala med Betala P, EasyPark, Parkster eller SMS.",
  },
  {
    match: /^(?:nacka forum p-hus|nacka forum parkeringsgarage)$/i,
    operator: "Parkman (Nacka Forum)",
    address: "Forumvägen 32",
    ownCharge: "20 kr/30 min",
    priceText: "3 tim gratis/dag · därefter20 kr/30 min · maxtaxa250 kr/dygn",
    rateList: [
      "3 timmar fri parkering per dygn för centrumets besökare",
      "Därefter20 kr per påbörjad30 min",
      "Maxtaxa250 kr per dygn",
      "Infartsparkering plan -1:40 kr/dag vardagar06-22 (räknas inte in i de3 fria timmarna)",
    ],
    rateSource: "Nacka Forum (nackaforum.se)",
    facilityUrl: "https://www.nackaforum.se/parkeringssystem",
    note: "Garaget öppet alla dagar06:00-22:00, maxtakhöjd2,30 m. Kameror läser registreringsnumret – ingen p-skiva. Medlemmar i Nacka Forum Club med registrerat fordon har4 timmar fri parkering per dygn (första besöket) samt fri parkering vardagskvällar efter18:00 och helgen.78 elbilsplatser, laddning4 kr/kWh.",
  },
  {
    match: /^(?:klara )?zenit$/i,
    operator: "Aimo Park",
    address: "Klara Norra Kyrkogata 14",
    priceText: "Pris osäkert",
    facilityUrl: "https://vasakronan.se/klarazenit-parkering/",
    kind: "garage",
    note: "Klara Zenit garaget (zonkod33700) drivs av Aimo Park, infart06-21, utfart dygnet runt,157 platser varav41 laddplatser. Aimo/Vasakronan publicerar ingen besökstaxa. ParkMe anger48 kr per30 min och435 kr dygn; Parkopedia anger98 kr/tim vardagar,50 kr/tim helg och495 kr dygn – källorna stämmer inte överens, skylten på plats gäller.",
  },
  {
    ids: ["osm-node-300170580"],
    operator: "Aimo Park",
    address: "Birger Jarlsgatan 6",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/birger-jarlsgatan-6-garage/",
    note: "Aimo Park (163 platser, öppet06-23) publicerar inget korttidspris på anläggningssidan – endast abonnemang. Parkopedia anger66 kr/30 min (vardag),71 kr/30 min vardag10-14 och640 kr dygn; ParkMe anger49 kr/30 min vardag,30 kr/30 min helg och435 kr dygn. Källorna stämmer inte överens, skylten på plats gäller.",
  },
  {
    match: /^anglais(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Biblioteksgatan 32",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/anglais-garage/",
    note: "Aimo Park (69 platser, öppet IN07-20) publicerar inget korttidspris på anläggningssidan – endast abonnemang (oreserverad plats7715 kr/månad). Parkopedia anger248 kr för2 timmar men listar fel antal platser. Ingen tillförlitlig källa hittades för besökstaxan – skylten på plats gäller.",
  },
  {
    match: /^kista galleria (?:öster|söder|norr)$/i,
    operator: "Parkman (Kista Galleria)",
    address: "Hanstavägen 55",
    ownCharge: "55 kr/tim",
    priceText: "2 tim gratis/dag · därefter55 kr/tim · maxtaxa400 kr/dygn",
    rateList: [
      "2 timmar fri parkering per dygn",
      "Därefter55 kr per påbörjad timme",
      "Maxtaxa400 kr per dygn",
    ],
    rateSource: "Kista Galleria (kistagalleria.se) och Parkman",
    facilityUrl: "https://www.kistagalleria.se/en/parking/",
    note: "Zonkod7546,1127 platser, fri höjd1,9 m. Norra och södra garaget öppna00-24, östra garaget07-22. Bomlöst kameraparkering; betala i automat, EasyPark, autopay.io eller faktura (49 kr).14 laddplatser på plan -2.",
  },
  {
    match: /^(?:mörby centrum parkering|parkeringshus mörby centrum|mörby centrum p-hus(?: - våning \d)?)$/i,
    operator: "Aimo Park",
    address: "Mörbyleden 2",
    ownCharge: "10 kr/15 min",
    priceText: "2 tim gratis vardagar /3 helg · därefter10 kr/15 min ·300 kr/dygn",
    rateList: [
      "Vardagar00-24: fri parkering upp till2 h per dygn, därefter10 kr per påbörjad15 min",
      "Dag före helgdag och helgdag00-24: fri parkering upp till3 h per dygn, därefter10 kr per påbörjad15 min",
      "24 h300 kr",
    ],
    rateSource: "Aimo Park (aimopark.se) och Danderydscentrum.se",
    facilityUrl: "https://www.aimopark.se/en/cities/danderyd/p-hus-danderyds-centrum/",
    note: "Zonkod3871, P-hus Mörby Centrum (Danderyds Centrum),844 platser, fri höjd2,2 m, IN/UT00-24. Bom- och portlöst med kameror (Aimo Park Easy).75 ladduttag. Hyrplats via Aimo Park. Obs: Aimo har även en mindre utomhusplats (zon3655, max30 min) som inte gäller det här p-huset.",
  },
  {
    match: /^liljeholmstorget(?: garage)?$/i,
    operator: "Parkman (Liljeholmstorget Galleria)",
    address: "Nybohovsbacken 38",
    ownCharge: "35 kr/tim",
    priceText: "35 kr/tim · helger2 timmar gratis · maxtaxa200 kr/dygn",
    rateList: [
      "Mån-fre35 kr per påbörjad timme",
      "Lör-sön: första2 timmarna0 kr, därefter35 kr per påbörjad timme",
      "Maxpris per dygn200 kr",
    ],
    rateSource: "Liljeholmstorget Galleria (liljeholmstorget.se) och Parkman",
    facilityUrl: "https://www.liljeholmstorget.se/parkering/",
    note: "Garaget öppet06:00-22:00,900 platser, fri höjd2,1 m,8 laddstationer. Bomlöst kameraparkering. Vardagar2 timmar gratis mot köp över200 kr på ICA eller Willys (biljett i kassan). Dagsparkering från1300 kr/månad.",
  },
  {
    match: /^sickla köpkvarter(?: p-hus & parkering)?$/i,
    operator: "Parkman (Sickla köpkvarter)",
    address: "Hamnvägen 4",
    ownCharge: "20 kr/30 min",
    priceText: "1 tim gratis/dag · därefter20 kr/30 min · maxtaxa300 kr/dygn",
    rateList: [
      "1 timme fri parkering per dygn",
      "Därefter20 kr per påbörjad30 min",
      "Maxtaxa300 kr per dygn",
    ],
    rateSource: "Parkman (parkman.se)",
    facilityUrl: "https://www.parkman.se/vara-parkeringar/",
    note: "Sickla köpkvarters p-hus, bomlöst kameraparkering med Autopay/EasyPark. Kontrollera skyltning på plats.",
  },
  {
    ids: ["nobil-SWE_084538"],
    operator: "Parkman (Sickla Front II)",
    ownCharge: "25 kr/tim",
    priceText: "2 tim gratis vardagar /3 helg · därefter25 kr/tim",
    rateList: [
      "Vardagar:2 timmar fri parkering per dygn, därefter25 kr per timme",
      "Helger:3 timmar fri parkering per dygn",
    ],
    rateSource: "Parkman (parkman.se)",
    facilityUrl: "https://www.parkman.se/vara-parkeringar/",
    note: "Sickla Front II parkeringshus (P1). Bomlöst kameraparkering. Kontrollera skyltning på plats.",
  },
  {
    ids: ["osm-node-7203100082", "nobil-SWE_70654"],
    operator: "Aimo Park",
    address: "Härdgången 13-15",
    ownCharge: "52 kr/30 min",
    priceText: "52 kr/30 min · 57 kr/30 min vardag 10-14 · 550 kr/dygn",
    rateList: [
      "Alla dagar 00-24 52 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 57 kr per påbörjad 30 min",
      "24 h 550 kr",
      "Max parkeringstid 24 h",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/norra-stationsgatan-61-garage/",
    note: "Zonkod 3315, plan 2, i Hagastaden nära Karolinska. Öppet mån-fre IN 06:00-20:00, lör-sön IN 08:00-20:00, UT 00-24. 476 platser (varav 10 laddplatser), fri höjd 2,0 m. Serviceavgift kan tillkomma.",
  },
  {
    match: /^(?:p-hus )?dn-huset$/i,
    operator: "Aimo Park",
    address: "Gjörwellsgatan 32-34",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/p-hus-dn-huset/",
    note: "Aimo Park (400 platser, öppet IN06-20) publicerar inget korttidspris på anläggningssidan – endast abonnemang (oreserverad plats2600 kr/månad). Ingen tillförlitlig källa för besökstaxan hittades – skylten på plats gäller.",
  },
  {
    match: /^farsta centrum(?: p-hus & parkering| - (?:ica|kund)garaget)?$/i,
    operator: "Aimo Park (Farsta Centrum)",
    address: "Farstavägen 20",
    ownCharge: "25 kr/30 min",
    priceText: "2 tim gratis/dag · därefter25 kr/30 min · maxtaxa240 kr/dygn",
    rateList: [
      "2 timmar fri parkering per dygn",
      "Därefter25 kr per påbörjad halvtimme",
      "Max240 kr per dygn",
    ],
    rateSource: "Farsta Centrum (farstacentrum.se)",
    facilityUrl: "https://farstacentrum.se/hitta-till-och-i-farsta-centrum/",
    note: "1700 platser: kundgaraget vid Farstavägen (entré ICA Kvantum) samt utomhus på Storforsplan och Farstaplan. Bomlöst kameraparkering (Aimo Park Easy/autopay), ingen p-skiva. Stockholms Stads infartsparkering ligger kvar på Munkforsplan med egen taxa. Betala i automat, autopay.io eller faktura.",
  },
  {
    match: /^haninge centrum(?: p-hus)?$/i,
    operator: "Parkman (Haninge Centrum)",
    address: "Runstensvägen 1",
    ownCharge: "20 kr/30 min",
    priceText: "2 tim gratis/dag · därefter20 kr/30 min · maxtaxa250 kr/dygn",
    rateList: [
      "2 timmar fri parkering per dygn",
      "Därefter20 kr per påbörjad halvtimme",
      "Maxtaxa250 kr per dygn",
    ],
    rateSource: "Haninge Centrum (haningecentrum.se) och Parkman",
    facilityUrl: "https://haningecentrum.se/information/hitta/",
    note: "Öppet00-24,850 platser, fri höjd2,1 m,5 laddstationer. Bomlöst kameraparkering (Autopay). Medlemmar i parkeringsklubben får3 timmar fri parkering per dygn. De fria timmarna kan delas upp vid flera besök samma dag. Fakturavgift39 kr (endast företag).",
  },
  {
    match: /^tyresö centrum(?: p-hus)?$/i,
    operator: "Parkman (Tyresö Centrum)",
    address: "Myggdalsplan 32",
    ownCharge: "20 kr/30 min",
    priceText: "3 tim gratis/dag · därefter20 kr/30 min",
    rateList: [
      "3 timmar fri parkering per dygn",
      "Därefter20 kr per påbörjad halvtimme",
      "Bollmora torg:20 kr per påbörjad halvtimme alla dagar (ingen fri tid)",
    ],
    rateSource: "Tyresö Centrum (tyresocentrum.se) och Parkman",
    facilityUrl: "https://www.tyresocentrum.se/om-oss/parkering",
    note: "Zonkod7630,648 platser, fri höjd2,2 m, öppet05-01. Bomlöst kameraparkering (Autopay/EasyPark). ICA-garaget (2,2 m) och COOP-garaget (3,3 m). De fria timmarna räknas totalt per dygn över alla ytor. Parkeringförbud01-05 på samtliga parkeringar. Laddstationer finns ej.",
  },
  {
    match: /^jakobsbergs centrum(?: p-hus)?$/i,
    operator: "Parkman (Jakobsbergs Centrum)",
    address: "Riddarplatsen 2",
    ownCharge: "20 kr/tim",
    priceText: "2 tim gratis/dag · därefter20 kr/tim · maxtaxa180 kr/dygn",
    rateList: [
      "2 timmar fri parkering per dygn",
      "Därefter20 kr per påbörjad timme",
      "Maxtaxa180 kr per dygn",
    ],
    rateSource: "Jakobsbergs Centrum (jakobsbergscentrum.se) och Parkman",
    facilityUrl: "https://www.jakobsbergscentrum.se/parkering-3/",
    note: "Zonkod7711 (Riddarplatsen),210 utomhusplatser, öppet00-24. Bomlöst kameraparkering (Autopay/EasyPark/Parkster). Tornérplatsen (zon17553) har samma taxa. Boende kan köpa kvällsabonnemang för Riddarparkeringen,500 kr/månad18-09.",
  },
  {
    match: /^fleminggatan\/s:t eriksgatan$/i,
    operator: "Aimo Park",
    address: "Kronobergsgatan 25",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/fleminggatan--st-eriksgatan-garage/",
    note: "Aimo Park (115 platser, öppet IN07-22) publicerar inget korttidspris på anläggningssidan – endast abonnemang (oreserverad plats4570 kr/månad). Ingen tillförlitlig källa för besökstaxan hittades – skylten på plats gäller.",
  },
  {
    // OSM:ns "Tumba centrum" – inte ocm-laddstationen med samma namn.
    ids: ["osm-way-233984648"],
    operator: "Parkman (Tumba Centrum)",
    address: "Tumba torg 115",
    ownCharge: "20 kr/30 min",
    priceText: "2 tim gratis/dag · därefter20 kr/30 min · maxtaxa200 kr/dygn",
    rateList: [
      "Parkeringsgarage plan 2 och3:2 timmar fri parkering per dygn, därefter20 kr per påbörjad halvtimme",
      "Korttidsparkering (utomhus):1 timme fri, därefter20 kr per påbörjad halvtimme",
      "Nattaxa plan2,22-09:90 kr för hela perioden",
      "Maxtaxa200 kr per dygn",
    ],
    rateSource: "Tumba Centrum (tumbacentrum.se) och Parkman",
    facilityUrl: "https://www.tumbacentrum.se/parkering",
    note: "Zonkod Tumba torg,600 platser, varmgarage1,9 m och kallgarage2,1 m, öppet00-24,28 laddstationer. Bomlöst kameraparkering (Autopay). Medlemmar i parkeringsklubben får3 timmar fri parkering per dygn i garaget. De fria timmarna kan delas upp vid flera besök samma dag. Plan4 är endast förhyrd.",
  },
  {
    match: /^(?:p-hus )?östgötagatan 6(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Östgötagatan 6",
    ownCharge: "50 kr/30 min",
    priceText: "50 kr/30 min · 55 kr/30 min vardag 10-14 · 550 kr/dygn",
    rateList: [
      "Alla dagar 00-24 50 kr per påbörjad 30 min",
      "Mån-fre 10:00-14:00 55 kr per påbörjad 30 min",
      "24 h 550 kr",
      "Max parkeringstid 24 h",
    ],
    rateSource: "Aimo Park (aimopark.se)",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/ostgotagatan-6-garage/",
    note: "Zonkod3445. Öppet alla dagar IN06:00-21:00, UT00-24.448 platser, fri höjd2,0 m, uppvärmd. Serviceavgift kan tillkomma.",
  },
  {
    ids: ["osm-node-1484768976"],
    operator: "Stockholms Stads Parkerings AB",
    address: "Torsgatan 31",
    ownCharge: "60 kr/tim",
    priceText: "60 kr/tim · 295 kr/24 h",
    rateList: [
      "Besöksparkering60 kr per timme, alla dagar00-24",
      "Kväll19-24:75 kr",
      "Natt00-08:75 kr",
      "24 h295 kr",
      "Laddning besökare3 kr/kWh",
    ],
    rateSource: "Stockholms stad (stockholmparkering.se)",
    facilityUrl: "https://www.stockholmparkering.se/anlaggningar/104232/S-t-Eriksplan%2c-Phus",
    note: "P-hus S:t Eriksplan i Atlasområdet, områdeskod84. Öppet alla dagar06:00-24:00, utfart dygnet runt.232 platser (enligt stadens data213 enligt annan källa), fri höjd2,05 m. Betala med Parkster, ePARK, Mobill eller EasyPark.",
  },
  {
    match: /^söderhallsgaraget$/i,
    operator: "Stockholms Stads Parkerings AB",
    address: "Västgötagränd 6",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.stockholmparkering.se/parkeringar/besoksparkera/",
    note: "Stockholm Parkering driver garaget (Västgötagränd6,89 platser, fri höjd1,90 m, öppet mån-fre06:30-24:00, lör-sön09:00-24:00) men publicerar ingen besökstaxa. ParkMe/INRIX anger50 kr per timme,50 kr kväll18-24,50 kr natt00-08 och250 kr dygn – ingen officiell källa kunde verifiera beloppen, skylten på plats gäller.",
  },
  {
    match: /^hagagatan 27(?:, garage)?$/i,
    operator: "Aimo Park",
    address: "Hagagatan 27",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/hagagatan-27-garage/",
    note: "Aimo Park ger inget publicerat korttidspris för garaget (204 platser, fri höjd2,1 m, IN mån-fre06-20 och lör-sön08-20). Abonnemang från1950 kr/månad. Priset på skylten vid inforningen gäller.",
  },
  {
    // Aimo: endast långtidsparkering – ingen korttidsavgift finns att visa.
    ids: ["osm-node-4353026890"],
    operator: "Aimo Park",
    address: "Pipersgatan 29-31",
    note: "Aimo Park: endast långtidsparkering (reserverad plats4440 kr/månad), ingen korttidsparkering erbjuds i garaget (31 platser, fri höjd2,0 m). Besökare har inte tillgång.",
    facilityUrl: "https://www.aimopark.se/en/cities/stockholm/pipersgatan-29-31-garage/",
  },
  {
    match: /^solna gate$/i,
    operator: "Aimo Park",
    address: "Hemvärnsgatan 9",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.aimopark.se/en/cities/solna/solna-gate-garage/",
    note: "Aimo Park: garage (Hemvärnsgatan9,323 platser, fri höjd1,95 m, öppet dygnet runt) publicerar inget korttidspris – endast abonnemang2300-2329 kr/månad. Uteplatsen bredvid (zon3001/3521) kostar45 kr timme och150 kr dygn, men gäller inte garaget. Skylten i garaget gäller.",
  },
  {
    match: /^linnégatan 1$/i,
    operator: "EPark",
    address: "Linnégatan 1",
    priceText: "Pris osäkert",
    facilityUrl: "https://parkeringar.nu/stockholm/",
    note: "Garaget vid Linnégatan1 på Östermalm saknar publicerad besökstaxa – varken operatören EPark eller parkeringsförmedlare listar pris. Områdets skyltning gäller; recensioner (ej verifierade) nämner dygnspris kring495 kr och1 timme fri parkering.",
  },
  {
    ids: ["nobil-SWE_70684"],
    operator: "Aimo Park",
    address: "Framstegsgatan 9",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.aimopark.se/en/cities/solna/p-hus-framstegsgatan/",
    note: "Nya Karolinskas parkeringshus (Aimo,763 platser, fri höjd2,1 m, öppet dygnet runt) har inget publicerat korttidspris. Locum (Region Stockholm) anger30 kr/tim för besökare vid Solna sjukhusområde, och Aimos uteparkering bredvid (zon3502, Gävlegatan51) kostar30 kr/1h med max3h parkeringstid – men priset för garaget är inte publicerat, skylten gäller.",
  },
  {
    // Swedavia Arlanda – "Långtid" i den officiella prislistan (kontrollerad 2026-12-23).
    match: /^p2 beta långtidsparkering/i,
    operator: "Swedavia",
    address: "Stockholm Arlanda Airport",
    area: "Arlanda",
    priceText: "899 kr/vecka utan förbokning",
    rateList: [
      "Långtid utan förbokning 899 kr/vecka",
      "Abonnemang 1 408 kr/månad ex moms",
    ],
    rateSource: "Swedavia",
    facilityUrl: "https://www.swedavia.se/arlanda/parkering/parkeringar-priser/",
    note: "Swedavias officiella prislista (kontrollerad 2026-12-23). Bussen till och från P2 Beta stannar vid Terminal 2 och 4; gångtiden till Terminal 5 är cirka 7 minuter.",
  },
  {
    // Swedavias prislista (2026-12-23) nämner inte P1 Långtidsparkering – bara P2 Beta och P3 Alfa.
    // Samma anläggning står i källorna som "P1 Långtidsparkering vid E4 …" och "Långtidsparkering P1".
    match: /^(p1 långtidsparkering|långtidsparkering p1)\b/i,
    operator: "Swedavia",
    area: "Arlanda",
    priceText: "Pris osäkert",
    facilityUrl: "https://www.swedavia.se/arlanda/parkering/parkeringar-priser/",
    note: "P1 Långtidsparkering finns inte i Swedavias officiella prislista (kontrollerad 2026-12-23), som bara visar P2 Beta och P3 Alfa som långtid. Tredjepartsuppgifter om P1 är gamla eller motstridiga, så ingen taxa är verifierad – kontrollera med Swedavia innan du parkerar.",
  },
];


// Meningen "priset är inte verifierat" får inte stå kvar på en anläggning som
// precis fått sitt publicerade pris – då motsäger detaljen sig själv.
const CONTRADICTORY_NOTE_PATTERNS = [
  /Pris är inte verifierat[^.]*\.?/gi,
  /Pris saknas eller är osäkert i OpenStreetMap[^.]*\.?/gi,
  /Parkeringens avgift är inte verifierad[^.]*\.?/gi,
  /Ingen parkeringsavgift publiceras i källan[^.]*\.?/gi,
  /Avgift är inte verifierad[^.]*\.?/gi,
  // Källorna ovanför är avsedda för poster utan pris – när ett pris väl finns
  // får meningen om att beloppet saknas inte stå kvar bredvid det.
  /Pris saknas i Stockholm Parkerings aktuella data[^.]*\.?/gi,
  /Pris saknas i Stockholm Parkerings API[^.]*\.?/gi,
  /OpenStreetMap anger att avgift finns men uppger inget belopp\.?/gi,
];

function dropContradictoryNotes(text: string): string {
  return CONTRADICTORY_NOTE_PATTERNS
    .reduce((value, pattern) => value.replace(pattern, ""), text)
    .replace(/\s{2,}/g, " ")
    .replace(/(^|[.!?])\s+(?=\.)/g, "$1 ")
    .trim();
}

function lacksPublishedCharge(place: ParkingPlace): boolean {
  const text = (place.priceText ?? "").trim();
  // "33 kr/20 min enligt OpenStreetMap" och "Avgiftsfri enligt OpenStreetMap"
  // är inte publicerade avgifter: cleanParkingPlaces rensar bort OSM-belopp
  // för garagen, så uppgiften försvinner ändå – operatörens egna taxa får
  // fylla i direkt (t.ex. P-hus Ringen där OSM ännu tror att det är gratis).
  if (/enligt\s+(?:openstreetmap|osm)\b/i.test(text)) return true;
  // Ett ställe markerat som gratis av en annan källa har redan sitt pris –
  // inget skrivs över det. Gratispåståenden från OSM (fee=no) är däremot
  // oförändrad kartdata och får inte spärra operatörens publicerade taxa.
  if (place.free) return place.source === "osm";
  if (/pris ej|ej verifierat|pris saknas|ej rapporterat|osäkert/i.test(text)) return true;
  // "Garageavgift" utan belopp är en platshållare i kartdatan, inte ett taxa –
  // och "3 tim fritt/dag" är en tidsuppgift, inte ett publicerat belopp. Ett
  // riktigt pris innehåller valuta; utan kr/SEK får tabellen fylla i taxan
  // (redovisad i rateList med den fria tiden intakt).
  return !/\d+\s*(?:kr|SEK|öre)\b/i.test(text);
}

export function applyPublicFacilitySource(place: ParkingPlace): ParkingPlace {
  // Stadens egna gatuföreskrifter är redigare än den här
  // tabellen och får aldrig skrivas över.
  if (place.source === "stockholm-open-data") return place;
  // Stadens eget API får bara fyllas i där det självt saknar besökstaxa – har
  // API:t redan ett pris gäller det, aldrig tabellen.
  if (place.source === "api" && !lacksPublishedCharge(place)) return place;
  const entry = PUBLIC_FACILITY_SOURCES.find((candidate) =>
    (candidate.ids?.includes(place.id) ?? false)
    || (candidate.match?.test((place.name ?? "").trim()) ?? false));
  if (!entry) return place;
  const merged: ParkingPlace = {
    ...place,
    operator: place.operator ?? entry.operator,
    address: /[0-9]/.test(place.address ?? "") ? place.address : (entry.address ?? place.address),
    area: (place.area ?? "").trim().toLowerCase() === "stockholm" ? (entry.area ?? place.area) : place.area,
    // Källan (Hiltons egen sida) säger att platsen är ett garage – då är inte
    // OpenStreetMaps antagande om en öppen yta får inte längre bestämma etiketten.
    ...(entry.kind && !isGarageName(place.name) && place.kind !== "garage" ? { kind: entry.kind } : null),
  };
  // Ett pris som redan finns i källan behålls – tabellen fyller bara luckor.
  if (lacksPublishedCharge(place)) {
    if (entry.priceText) {
      merged.priceText = entry.priceText;
      // Operatörens taxa bevisar att OSM:s gratismarkering (fee=no) är gammal
      // kartdata: platsen betalar igen i stället för att stå som avgiftsfri.
      if (merged.free && place.source === "osm") merged.free = false;
    }
    if (entry.ownCharge) merged.ownCharge = entry.ownCharge;
    if (entry.rateList) merged.rateList = entry.rateList;
    if (entry.rateSource) merged.rateSource = entry.rateSource;
    if (entry.facilityUrl) merged.facilityUrl = entry.facilityUrl;
  }
  let baseNote = (merged.note ?? "").trim();
  const hasPublishedPrice = Boolean(entry.priceText || entry.rateList);
  if (hasPublishedPrice) baseNote = dropContradictoryNotes(baseNote);
  // Ett abonnemangspris är inte ingen timtaxa: meningen får inte påstå att allt är
  // okänt när månadspriset just är känt och citerat.
  if (!entry.priceText && entry.rateList?.length) {
    baseNote = baseNote.replace(/Parkeringens avgift är inte verifierad i källan\./gi, "Timtaxa publiceras inte – priset nedan gäller abonnemang.").trim();
  }
  if (entry.note && !baseNote.includes(entry.note.slice(0, 40))) {
    merged.note = [baseNote, entry.note].filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
  }
  return merged;
}

export function applyPublicFacilitySources(places: ParkingPlace[]): ParkingPlace[] {
  return places.map((place) => applyPublicFacilitySource(place));
}
