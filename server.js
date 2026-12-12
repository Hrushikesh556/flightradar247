// server.ts
import "dotenv/config";
import express2 from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// server/app.ts
import "dotenv/config";
import express from "express";
import { z as z6 } from "zod";

// server/rateLimit.ts
function createRateLimiter(options) {
  const buckets = /* @__PURE__ */ new Map();
  return (req, res, next) => {
    const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "unknown";
    const key = `${options.keyPrefix || "api"}:${ip}`;
    const now = Date.now();
    if (buckets.size > 5e3) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) {
          buckets.delete(k);
        }
      }
    }
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    const remaining = Math.max(0, options.maxRequests - bucket.count);
    res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader(
      "X-RateLimit-Reset",
      String(Math.ceil(bucket.resetAt / 1e3))
    );
    if (bucket.count > options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        error: "Too many requests. Please slow down and try again.",
        retryAfterSec
      });
    }
    next();
  };
}

// server/services/airports.ts
var OURAIRPORTS_CSV_URLS = [
  "https://davidmegginson.github.io/ourairports-data/airports.csv",
  "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv"
];
function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}
function haversineNm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => deg * Math.PI / 180;
  const R = 3440.065;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
function bearingDeg(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => deg * Math.PI / 180;
  const toDeg = (rad) => rad * 180 / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}
function angleDiffDeg(a, b) {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}
var AirportService = class {
  constructor() {
    this.airports = [];
    this.byCode = /* @__PURE__ */ new Map();
    this.loadingPromise = null;
    this.lastLoadedAt = null;
    this.lastLatencyMs = null;
    this.lastError = null;
    this.status = "operational";
  }
  async ensureLoaded() {
    if (this.airports.length > 0) return;
    if (this.loadingPromise) {
      await this.loadingPromise;
      return;
    }
    this.loadingPromise = this.loadInternal().finally(() => {
      this.loadingPromise = null;
    });
    await this.loadingPromise;
  }
  indexAirports(list) {
    this.airports = list;
    this.byCode.clear();
    for (const ap of list) {
      if (ap.ident) this.byCode.set(ap.ident.toUpperCase(), ap);
      if (ap.icaoCode) this.byCode.set(ap.icaoCode.toUpperCase(), ap);
      if (ap.iataCode) this.byCode.set(ap.iataCode.toUpperCase(), ap);
    }
  }
  async loadInternal() {
    const start = Date.now();
    for (const url of OURAIRPORTS_CSV_URLS) {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "flightradar247/1.0" },
          signal: AbortSignal.timeout(15e3)
        });
        if (!res.ok) continue;
        const csvText = await res.text();
        const lines = csvText.split(/\r?\n/);
        if (lines.length < 2) continue;
        const header = parseCsvLine(lines[0]);
        const idx = (name) => header.indexOf(name);
        const iIdent = idx("ident");
        const iType = idx("type");
        const iName = idx("name");
        const iLat = idx("latitude_deg");
        const iLon = idx("longitude_deg");
        const iElev = idx("elevation_ft");
        const iCountry = idx("iso_country");
        const iMuni = idx("municipality");
        const iGps = idx("gps_code");
        const iIata = idx("iata_code");
        const iIcao = idx("icao_code");
        const parsed = [];
        for (let r = 1; r < lines.length; r += 1) {
          const line = lines[r];
          if (!line) continue;
          const cols = parseCsvLine(line);
          const type = cols[iType] || "";
          const iata = (cols[iIata] || "").trim().toUpperCase() || null;
          const icao = (cols[iIcao] || cols[iGps] || "").trim().toUpperCase() || null;
          if (type !== "large_airport" && type !== "medium_airport" && !(type === "small_airport" && iata)) {
            continue;
          }
          const lat = parseFloat(cols[iLat]);
          const lon = parseFloat(cols[iLon]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const elev = parseInt(cols[iElev], 10);
          parsed.push({
            ident: (cols[iIdent] || "").trim().toUpperCase(),
            icaoCode: icao,
            iataCode: iata,
            name: (cols[iName] || "").trim(),
            type,
            latitude: lat,
            longitude: lon,
            elevationFt: Number.isFinite(elev) ? elev : null,
            isoCountry: (cols[iCountry] || "").trim() || null,
            municipality: (cols[iMuni] || "").trim() || null
          });
        }
        if (parsed.length > 0) {
          this.indexAirports(parsed);
          this.lastLoadedAt = (/* @__PURE__ */ new Date()).toISOString();
          this.lastLatencyMs = Date.now() - start;
          this.lastError = null;
          this.status = "operational";
          return;
        }
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : "OurAirports fetch failed";
      }
    }
    if (this.airports.length === 0) {
      this.status = "degraded";
    }
  }
  findByCode(code) {
    const clean = code.trim().toUpperCase();
    return this.byCode.get(clean) ?? null;
  }
  async getAirportsInBounds(lamin, lomin, lamax, lomax, limit = 200, majorOnly = false) {
    await this.ensureLoaded();
    const matches = [];
    for (const ap of this.airports) {
      if (majorOnly && ap.type !== "large_airport") continue;
      if (ap.latitude >= lamin && ap.latitude <= lamax && ap.longitude >= lomin && ap.longitude <= lomax) {
        matches.push(ap);
      }
    }
    matches.sort((a, b) => {
      const rank = (ap) => ap.type === "large_airport" ? 0 : ap.type === "medium_airport" && ap.iataCode ? 1 : 2;
      return rank(a) - rank(b);
    });
    return matches.slice(0, limit);
  }
  async searchAirports(query, limit = 20) {
    await this.ensureLoaded();
    const q = query.trim().toLowerCase();
    if (!q) {
      return this.airports.filter((a) => a.type === "large_airport").slice(0, limit);
    }
    const qUpper = q.toUpperCase();
    const exact = this.byCode.get(qUpper);
    const scored = [];
    for (const ap of this.airports) {
      let score = 0;
      if (ap.iataCode === qUpper || ap.icaoCode === qUpper || ap.ident === qUpper) {
        score = 100;
      } else if (ap.iataCode?.startsWith(qUpper) || ap.icaoCode?.startsWith(qUpper) || ap.ident.startsWith(qUpper)) {
        score = 80;
      } else if (ap.name.toLowerCase().includes(q)) {
        score = ap.type === "large_airport" ? 70 : 50;
      } else if (ap.municipality?.toLowerCase().includes(q)) {
        score = ap.type === "large_airport" ? 60 : 40;
      }
      if (score > 0) {
        if (ap.type === "large_airport") score += 10;
        scored.push({ airport: ap, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    const list = scored.slice(0, limit).map((s) => s.airport);
    if (exact && !list.some((a) => a.ident === exact.ident)) {
      list.unshift(exact);
    }
    return list.slice(0, limit);
  }
  getCount() {
    return this.airports.length;
  }
  getHealth() {
    return {
      id: "ourairports",
      name: "OurAirports Global Database",
      status: this.airports.length > 0 ? this.status : "offline",
      lastSuccessAt: this.lastLoadedAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: "Public Domain (CC0)",
      attributionUrl: "https://ourairports.com/data/"
    };
  }
};
var airportService = new AirportService();

// server/cache.ts
function isValidHttpUrl(value) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function resolveUpstashConfig() {
  const rawUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const rawToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!rawUrl || !rawToken) return null;
  if (isValidHttpUrl(rawUrl) && !isValidHttpUrl(rawToken)) {
    return { url: rawUrl, token: rawToken };
  }
  if (isValidHttpUrl(rawToken) && !isValidHttpUrl(rawUrl)) {
    return { url: rawToken.replace(/\/+$/, ""), token: rawUrl };
  }
  return null;
}
var CacheService = class {
  constructor() {
    this.memory = /* @__PURE__ */ new Map();
    this.upstash = resolveUpstashConfig();
    this.maxMemoryEntries = 600;
    this.upstashDisabledUntil = 0;
  }
  get backend() {
    return this.upstash && Date.now() >= this.upstashDisabledUntil ? "upstash-redis" : "memory";
  }
  async get(key) {
    const now = Date.now();
    const local = this.memory.get(key);
    if (local) {
      if (local.expiresAt > now) {
        return local.value;
      }
      this.memory.delete(key);
    }
    if (this.upstash && now >= this.upstashDisabledUntil) {
      try {
        const res = await fetch(this.upstash.url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.upstash.token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(["GET", key]),
          signal: AbortSignal.timeout(2500)
        });
        if (res.ok) {
          const data = await res.json();
          if (data.result) {
            const parsed = JSON.parse(data.result);
            this.setMemory(key, parsed, 8);
            return parsed;
          }
        } else if (res.status === 401 || res.status === 403) {
          this.upstashDisabledUntil = Date.now() + 3e5;
        }
      } catch {
        this.upstashDisabledUntil = Date.now() + 3e4;
      }
    }
    return null;
  }
  async set(key, value, ttlSeconds) {
    this.setMemory(key, value, ttlSeconds);
    if (this.upstash && Date.now() >= this.upstashDisabledUntil) {
      try {
        const res = await fetch(this.upstash.url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.upstash.token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify([
            "SET",
            key,
            JSON.stringify(value),
            "EX",
            Math.max(1, Math.round(ttlSeconds))
          ]),
          signal: AbortSignal.timeout(2500)
        });
        if (res.status === 401 || res.status === 403) {
          this.upstashDisabledUntil = Date.now() + 3e5;
        }
      } catch {
        this.upstashDisabledUntil = Date.now() + 3e4;
      }
    }
  }
  setMemory(key, value, ttlSeconds) {
    if (this.memory.size >= this.maxMemoryEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey) {
        this.memory.delete(oldestKey);
      }
    }
    this.memory.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1e3
    });
  }
};
var cacheService = new CacheService();

// server/providers/adsbFi.ts
import { z } from "zod";

// server/providers/types.ts
var HELICOPTER_TYPES = /* @__PURE__ */ new Set([
  "R22",
  "R44",
  "R66",
  "B06",
  "B206",
  "B407",
  "B412",
  "B429",
  "B430",
  "B505",
  "EC20",
  "EC30",
  "EC35",
  "EC45",
  "EC55",
  "EC75",
  "H125",
  "H130",
  "H135",
  "H145",
  "H155",
  "H160",
  "H175",
  "H215",
  "H225",
  "AS50",
  "AS55",
  "AS65",
  "AW09",
  "AW39",
  "AW69",
  "AW89",
  "S76",
  "S92",
  "S61",
  "S70",
  "H60",
  "UH60",
  "MH60",
  "MD50",
  "MD52",
  "MD60",
  "MD90",
  "BK17",
  "CH47",
  "H47",
  "V22"
]);
var CARGO_PREFIXES = [
  "FDX",
  "UPS",
  "GTI",
  "ABX",
  "ATN",
  "CLX",
  "GEC",
  "BOX",
  "CKS",
  "K4",
  "PAC",
  "SQC",
  "DHL",
  "BCS",
  "TAY",
  "NCR",
  "MPH",
  "KZR",
  "CJT",
  "AZG",
  "VDA",
  "ADB",
  "SOO",
  "KAL",
  "EVA",
  "NCA"
];
var CARGO_TYPES = /* @__PURE__ */ new Set([
  "B74F",
  "B748",
  "B744",
  "B77F",
  "B77L",
  "B76F",
  "B75F",
  "MD11",
  "A306",
  "A30B",
  "A33F",
  "B73F",
  "DC10",
  "AN12",
  "AN24",
  "IL76",
  "C130",
  "C17"
]);
var PRIVATE_GA_TYPES = /* @__PURE__ */ new Set([
  "C152",
  "C172",
  "C182",
  "C206",
  "C208",
  "C210",
  "C25A",
  "C25B",
  "C25C",
  "C510",
  "C525",
  "C550",
  "C560",
  "C56X",
  "C650",
  "C680",
  "C700",
  "C750",
  "PA28",
  "PA32",
  "PA34",
  "PA44",
  "PA46",
  "SR20",
  "SR22",
  "DA40",
  "DA42",
  "DA62",
  "BE36",
  "BE58",
  "BE9L",
  "BE20",
  "BE30",
  "BE35",
  "BE40",
  "PC12",
  "PC24",
  "TBM7",
  "TBM8",
  "TBM9",
  "GLF4",
  "GLF5",
  "GLF6",
  "G550",
  "G650",
  "G280",
  "GLEX",
  "GL5T",
  "GL7T",
  "CL30",
  "CL35",
  "CL60",
  "FA50",
  "FA7X",
  "FA8X",
  "F900",
  "F2TH",
  "LJ35",
  "LJ45",
  "LJ60",
  "LJ75",
  "HDJT",
  "EA50",
  "E50P",
  "E55P",
  "PRM1",
  "SF50",
  "P28A",
  "M20P",
  "RV7",
  "RV10"
]);
var AIRLINE_OPERATORS = {
  AAL: "American Airlines",
  DAL: "Delta Air Lines",
  UAL: "United Airlines",
  SWA: "Southwest Airlines",
  JBU: "JetBlue Airways",
  ASA: "Alaska Airlines",
  FFT: "Frontier Airlines",
  NKS: "Spirit Airlines",
  ACA: "Air Canada",
  WJA: "WestJet",
  BAW: "British Airways",
  DLH: "Lufthansa",
  AFR: "Air France",
  KLM: "KLM Royal Dutch Airlines",
  RYR: "Ryanair",
  EZY: "easyJet",
  IBE: "Iberia",
  SWR: "SWISS",
  AUA: "Austrian Airlines",
  SAS: "Scandinavian Airlines",
  FIN: "Finnair",
  TAP: "TAP Air Portugal",
  THY: "Turkish Airlines",
  UAE: "Emirates",
  QTR: "Qatar Airways",
  ETD: "Etihad Airways",
  SVA: "Saudia",
  SIA: "Singapore Airlines",
  CPA: "Cathay Pacific",
  ANA: "All Nippon Airways",
  JAL: "Japan Airlines",
  QFA: "Qantas",
  ANZ: "Air New Zealand",
  LAN: "LATAM Airlines",
  AVA: "Avianca",
  AMX: "Aeromexico",
  FDX: "FedEx Express",
  UPS: "UPS Airlines",
  GTI: "Atlas Air",
  CLX: "Cargolux",
  DHL: "DHL Air",
  BCS: "European Air Transport",
  ABX: "ABX Air",
  SKW: "SkyWest Airlines",
  ENY: "Envoy Air",
  RPA: "Republic Airways",
  JZA: "Jazz Aviation"
};
function resolveOperatorFromCallsign(callsign) {
  if (!callsign) return null;
  const clean = callsign.trim().toUpperCase();
  const match = clean.match(/^([A-Z]{3})\d/);
  if (!match) return null;
  return AIRLINE_OPERATORS[match[1]] ?? null;
}
function classifyAircraft(params) {
  const cat = params.emitterCategory?.toUpperCase() || "";
  const type = params.aircraftType?.toUpperCase() || "";
  const cs = params.callsign?.trim().toUpperCase() || "";
  if (cat === "A7" || HELICOPTER_TYPES.has(type)) {
    return "helicopter";
  }
  const csPrefix = cs.slice(0, 3);
  if (CARGO_PREFIXES.some((p) => cs.startsWith(p)) || CARGO_TYPES.has(type)) {
    return "cargo";
  }
  const isAirlineCallsign = /^[A-Z]{3}\d{1,4}[A-Z]?$/.test(cs);
  if (isAirlineCallsign || ["A3", "A4", "A5"].includes(cat)) {
    if (!PRIVATE_GA_TYPES.has(type)) {
      return "commercial";
    }
  }
  if (["A1", "A2"].includes(cat) || PRIVATE_GA_TYPES.has(type) || /^[NCGD]-?[A-Z0-9]{2,5}$/.test(cs) || cs.startsWith("N") && /^N\d{1,5}[A-Z]{0,2}$/.test(cs)) {
    return "private";
  }
  if (AIRLINE_OPERATORS[csPrefix]) {
    return "commercial";
  }
  return "other";
}
async function fetchJsonWithTimeout(url, init = {}, timeoutMs = 8e3) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "flightradar247/1.0 (+https://flightradar247.vercel.app)",
        ...init.headers || {}
      }
    });
    if (response.status === 429) {
      const retryHeader = response.headers.get("retry-after");
      const retryAfter = retryHeader ? parseInt(retryHeader, 10) || 60 : 60;
      return { ok: false, status: 429, retryAfter };
    }
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const data = await response.json();
    return { ok: true, status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

// server/providers/adsbFi.ts
var adsbFiAircraftSchema = z.object({
  hex: z.string(),
  flight: z.string().optional().nullable(),
  r: z.string().optional().nullable(),
  t: z.string().optional().nullable(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  alt_baro: z.union([z.number(), z.literal("ground")]).optional().nullable(),
  alt_geom: z.number().optional().nullable(),
  gs: z.number().optional().nullable(),
  track: z.number().optional().nullable(),
  true_heading: z.number().optional().nullable(),
  mag_heading: z.number().optional().nullable(),
  baro_rate: z.number().optional().nullable(),
  geom_rate: z.number().optional().nullable(),
  squawk: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  seen: z.number().optional().nullable(),
  seen_pos: z.number().optional().nullable(),
  ownOp: z.string().optional().nullable(),
  desc: z.string().optional().nullable(),
  ias: z.number().optional().nullable(),
  tas: z.number().optional().nullable(),
  mach: z.number().optional().nullable(),
  nav_altitude_mcp: z.number().optional().nullable(),
  nav_qnh: z.number().optional().nullable(),
  oat: z.number().optional().nullable(),
  wd: z.number().optional().nullable(),
  ws: z.number().optional().nullable()
});
var adsbFiResponseSchema = z.object({
  aircraft: z.array(adsbFiAircraftSchema).optional(),
  ac: z.array(adsbFiAircraftSchema).optional(),
  now: z.number().optional(),
  resultCount: z.number().optional()
});
function normalizeAdsbFiAircraft(raw, nowMs) {
  if (typeof raw.lat !== "number" || typeof raw.lon !== "number") {
    return null;
  }
  const icao24 = raw.hex.trim().toLowerCase();
  if (!/^[a-f0-9~]{4,8}$/i.test(icao24) || icao24.startsWith("~")) {
    return null;
  }
  const callsign = raw.flight ? raw.flight.trim().toUpperCase() || null : null;
  const onGround = raw.alt_baro === "ground";
  const altitudeFt = typeof raw.alt_baro === "number" ? Math.round(raw.alt_baro) : typeof raw.alt_geom === "number" ? Math.round(raw.alt_geom) : onGround ? 0 : null;
  const headingDeg = typeof raw.track === "number" ? Math.round(raw.track) : typeof raw.true_heading === "number" ? Math.round(raw.true_heading) : typeof raw.mag_heading === "number" ? Math.round(raw.mag_heading) : null;
  const verticalRateFpm = typeof raw.baro_rate === "number" ? Math.round(raw.baro_rate) : typeof raw.geom_rate === "number" ? Math.round(raw.geom_rate) : null;
  const seenSeconds = typeof raw.seen_pos === "number" ? Math.max(0, Math.round(raw.seen_pos)) : typeof raw.seen === "number" ? Math.max(0, Math.round(raw.seen)) : 0;
  const aircraftType = raw.t ? raw.t.trim().toUpperCase() || null : null;
  const emitterCategory = raw.category ? raw.category.trim().toUpperCase() : null;
  const operator = (raw.ownOp ? raw.ownOp.trim() : null) || resolveOperatorFromCallsign(callsign);
  return {
    icao24,
    callsign,
    registration: raw.r ? raw.r.trim().toUpperCase() || null : null,
    aircraftType,
    aircraftDescription: raw.desc ? raw.desc.trim() || null : null,
    operator,
    latitude: raw.lat,
    longitude: raw.lon,
    altitudeFt,
    geometricAltitudeFt: typeof raw.alt_geom === "number" ? Math.round(raw.alt_geom) : null,
    selectedAltitudeFt: typeof raw.nav_altitude_mcp === "number" ? Math.round(raw.nav_altitude_mcp) : null,
    groundSpeedKts: typeof raw.gs === "number" ? Math.round(raw.gs) : null,
    indicatedAirspeedKts: typeof raw.ias === "number" ? Math.round(raw.ias) : null,
    trueAirspeedKts: typeof raw.tas === "number" ? Math.round(raw.tas) : null,
    mach: typeof raw.mach === "number" ? Number(raw.mach.toFixed(3)) : null,
    headingDeg,
    verticalRateFpm,
    barometricQnhHpa: typeof raw.nav_qnh === "number" ? Number(raw.nav_qnh.toFixed(1)) : null,
    outsideAirTempC: typeof raw.oat === "number" ? Math.round(raw.oat) : null,
    windDirectionDeg: typeof raw.wd === "number" ? Math.round(raw.wd) : null,
    windSpeedKts: typeof raw.ws === "number" ? Math.round(raw.ws) : null,
    squawk: raw.squawk ? raw.squawk.trim() : null,
    onGround,
    emitterCategory,
    aircraftClass: classifyAircraft({
      emitterCategory,
      aircraftType,
      callsign
    }),
    lastObservedAt: new Date(nowMs - seenSeconds * 1e3).toISOString(),
    seenSeconds,
    provider: "adsb.fi"
  };
}
var AdsbFiProvider = class {
  constructor() {
    this.id = "adsb.fi";
    this.status = "operational";
    this.lastSuccessAt = null;
    this.lastLatencyMs = null;
    this.lastError = null;
    this.rateLimitUntil = 0;
    this.lastRequestAt = 0;
    this.queue = Promise.resolve();
  }
  isRateLimited() {
    return Date.now() < this.rateLimitUntil;
  }
  enqueue(fn) {
    const run = this.queue.then(async () => {
      const waitMs = Math.max(0, 1150 - (Date.now() - this.lastRequestAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      this.lastRequestAt = Date.now();
      return fn();
    });
    this.queue = run.then(
      () => void 0,
      () => void 0
    );
    return run;
  }
  async requestAndParse(url) {
    if (this.isRateLimited()) {
      throw new Error("ADSB.fi rate limit cooldown active");
    }
    return this.enqueue(async () => {
      if (this.isRateLimited()) {
        throw new Error("ADSB.fi rate limit cooldown active");
      }
      const start = Date.now();
      const res = await fetchJsonWithTimeout(url, {}, 7500);
      const latency = Date.now() - start;
      if (res.status === 429) {
        this.status = "rate_limited";
        this.rateLimitUntil = Date.now() + (res.retryAfter || 5) * 1e3;
        this.lastError = "HTTP 429 Too Many Requests";
        throw new Error(this.lastError);
      }
      if (!res.ok || !res.data) {
        this.status = "degraded";
        this.lastError = `HTTP ${res.status}`;
        throw new Error(`ADSB.fi returned status ${res.status}`);
      }
      const parsed = adsbFiResponseSchema.safeParse(res.data);
      if (!parsed.success) {
        this.status = "degraded";
        this.lastError = "Invalid ADSB.fi response payload";
        throw new Error(this.lastError);
      }
      const nowMs = Date.now();
      this.status = "operational";
      this.lastSuccessAt = new Date(nowMs).toISOString();
      this.lastLatencyMs = latency;
      this.lastError = null;
      const list = parsed.data.aircraft || parsed.data.ac || [];
      const results = [];
      for (const item of list) {
        const normalized = normalizeAdsbFiAircraft(item, nowMs);
        if (normalized) {
          results.push(normalized);
        }
      }
      return results;
    });
  }
  async fetchByViewport(query) {
    const dist = Math.min(250, Math.max(25, Math.round(query.radiusNm)));
    const lat = Number(query.lat.toFixed(3));
    const lon = Number(query.lon.toFixed(3));
    return this.requestAndParse(
      `https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/${dist}`
    );
  }
  async fetchByHex(icao24) {
    const clean = encodeURIComponent(icao24.trim().toLowerCase());
    const list = await this.requestAndParse(
      `https://opendata.adsb.fi/api/v2/icao/${clean}`
    );
    return list[0] ?? null;
  }
  async fetchByQuery(query) {
    const clean = query.trim().toUpperCase();
    if (!clean) return [];
    if (/^[A-F0-9]{6}$/i.test(clean)) {
      const byHex = await this.fetchByHex(clean).catch(() => null);
      return byHex ? [byHex] : [];
    }
    return this.requestAndParse(
      `https://opendata.adsb.fi/api/v2/callsign/${encodeURIComponent(clean)}`
    ).catch(() => []);
  }
  getHealth() {
    if (this.isRateLimited()) {
      this.status = "rate_limited";
    }
    return {
      id: "adsb.fi",
      name: "ADSB.fi Open Data",
      status: this.status,
      lastSuccessAt: this.lastSuccessAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: "Open Database License (ODbL v1.0)",
      attributionUrl: "https://opendata.adsb.fi/"
    };
  }
};

// server/providers/adsbLol.ts
import { z as z2 } from "zod";
var adsbAircraftSchema = z2.object({
  hex: z2.string(),
  flight: z2.string().optional().nullable(),
  r: z2.string().optional().nullable(),
  t: z2.string().optional().nullable(),
  lat: z2.number().min(-90).max(90).optional(),
  lon: z2.number().min(-180).max(180).optional(),
  alt_baro: z2.union([z2.number(), z2.literal("ground")]).optional().nullable(),
  alt_geom: z2.number().optional().nullable(),
  gs: z2.number().optional().nullable(),
  track: z2.number().optional().nullable(),
  true_heading: z2.number().optional().nullable(),
  mag_heading: z2.number().optional().nullable(),
  baro_rate: z2.number().optional().nullable(),
  geom_rate: z2.number().optional().nullable(),
  squawk: z2.string().optional().nullable(),
  category: z2.string().optional().nullable(),
  seen: z2.number().optional().nullable(),
  seen_pos: z2.number().optional().nullable(),
  ownOp: z2.string().optional().nullable(),
  desc: z2.string().optional().nullable(),
  ias: z2.number().optional().nullable(),
  tas: z2.number().optional().nullable(),
  mach: z2.number().optional().nullable(),
  nav_altitude_mcp: z2.number().optional().nullable(),
  nav_qnh: z2.number().optional().nullable(),
  oat: z2.number().optional().nullable(),
  wd: z2.number().optional().nullable(),
  ws: z2.number().optional().nullable()
});
var adsbResponseSchema = z2.object({
  ac: z2.array(adsbAircraftSchema).optional().default([]),
  now: z2.number().optional(),
  total: z2.number().optional()
});
var adsbRoutesetSchema = z2.array(
  z2.object({
    callsign: z2.string().optional(),
    airport_codes: z2.string().optional(),
    _airports: z2.array(
      z2.object({
        icao: z2.string().optional().nullable(),
        iata: z2.string().optional().nullable(),
        name: z2.string().optional().nullable(),
        lat: z2.number().optional().nullable(),
        lon: z2.number().optional().nullable(),
        countryiso2: z2.string().optional().nullable(),
        location: z2.string().optional().nullable()
      })
    ).optional()
  })
);
function normalizeAdsbAircraft(raw, nowMs) {
  if (typeof raw.lat !== "number" || typeof raw.lon !== "number") {
    return null;
  }
  const icao24 = raw.hex.trim().toLowerCase();
  if (!/^[a-f0-9~]{4,8}$/i.test(icao24) || icao24.startsWith("~")) {
    return null;
  }
  const callsign = raw.flight ? raw.flight.trim().toUpperCase() || null : null;
  const onGround = raw.alt_baro === "ground";
  const altitudeFt = typeof raw.alt_baro === "number" ? Math.round(raw.alt_baro) : typeof raw.alt_geom === "number" ? Math.round(raw.alt_geom) : onGround ? 0 : null;
  const headingDeg = typeof raw.track === "number" ? Math.round(raw.track) : typeof raw.true_heading === "number" ? Math.round(raw.true_heading) : typeof raw.mag_heading === "number" ? Math.round(raw.mag_heading) : null;
  const verticalRateFpm = typeof raw.baro_rate === "number" ? Math.round(raw.baro_rate) : typeof raw.geom_rate === "number" ? Math.round(raw.geom_rate) : null;
  const seenSeconds = typeof raw.seen_pos === "number" ? Math.max(0, Math.round(raw.seen_pos)) : typeof raw.seen === "number" ? Math.max(0, Math.round(raw.seen)) : 0;
  const aircraftType = raw.t ? raw.t.trim().toUpperCase() || null : null;
  const emitterCategory = raw.category ? raw.category.trim().toUpperCase() : null;
  const operator = (raw.ownOp ? raw.ownOp.trim() : null) || resolveOperatorFromCallsign(callsign);
  return {
    icao24,
    callsign,
    registration: raw.r ? raw.r.trim().toUpperCase() || null : null,
    aircraftType,
    aircraftDescription: raw.desc ? raw.desc.trim() || null : null,
    operator,
    latitude: raw.lat,
    longitude: raw.lon,
    altitudeFt,
    geometricAltitudeFt: typeof raw.alt_geom === "number" ? Math.round(raw.alt_geom) : null,
    selectedAltitudeFt: typeof raw.nav_altitude_mcp === "number" ? Math.round(raw.nav_altitude_mcp) : null,
    groundSpeedKts: typeof raw.gs === "number" ? Math.round(raw.gs) : null,
    indicatedAirspeedKts: typeof raw.ias === "number" ? Math.round(raw.ias) : null,
    trueAirspeedKts: typeof raw.tas === "number" ? Math.round(raw.tas) : null,
    mach: typeof raw.mach === "number" ? Number(raw.mach.toFixed(3)) : null,
    headingDeg,
    verticalRateFpm,
    barometricQnhHpa: typeof raw.nav_qnh === "number" ? Number(raw.nav_qnh.toFixed(1)) : null,
    outsideAirTempC: typeof raw.oat === "number" ? Math.round(raw.oat) : null,
    windDirectionDeg: typeof raw.wd === "number" ? Math.round(raw.wd) : null,
    windSpeedKts: typeof raw.ws === "number" ? Math.round(raw.ws) : null,
    squawk: raw.squawk ? raw.squawk.trim() : null,
    onGround,
    emitterCategory,
    aircraftClass: classifyAircraft({
      emitterCategory,
      aircraftType,
      callsign
    }),
    lastObservedAt: new Date(nowMs - seenSeconds * 1e3).toISOString(),
    seenSeconds,
    provider: "adsb.lol"
  };
}
var AdsbLolProvider = class {
  constructor() {
    this.id = "adsb.lol";
    this.status = "operational";
    this.lastSuccessAt = null;
    this.lastLatencyMs = null;
    this.lastError = null;
    this.rateLimitUntil = 0;
    this.lastRequestAt = 0;
    this.queue = Promise.resolve();
  }
  isRateLimited() {
    return Date.now() < this.rateLimitUntil;
  }
  enqueue(fn) {
    const run = this.queue.then(async () => {
      const waitMs = Math.max(0, 1600 - (Date.now() - this.lastRequestAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      this.lastRequestAt = Date.now();
      return fn();
    });
    this.queue = run.then(
      () => void 0,
      () => void 0
    );
    return run;
  }
  async requestAndParse(url) {
    if (this.isRateLimited()) {
      throw new Error("ADSB.lol rate limit cooldown active");
    }
    return this.enqueue(async () => {
      if (this.isRateLimited()) {
        throw new Error("ADSB.lol rate limit cooldown active");
      }
      const start = Date.now();
      const res = await fetchJsonWithTimeout(url, {}, 8500);
      const latency = Date.now() - start;
      if (res.status === 429) {
        this.status = "rate_limited";
        this.rateLimitUntil = Date.now() + (res.retryAfter || 10) * 1e3;
        this.lastError = "HTTP 429 Too Many Requests";
        throw new Error(this.lastError);
      }
      if (!res.ok || !res.data) {
        this.status = "degraded";
        this.lastError = `HTTP ${res.status}`;
        throw new Error(`ADSB.lol returned status ${res.status}`);
      }
      const parsed = adsbResponseSchema.safeParse(res.data);
      if (!parsed.success) {
        this.status = "degraded";
        this.lastError = "Invalid ADSB.lol response payload";
        throw new Error(this.lastError);
      }
      const nowMs = Date.now();
      this.status = "operational";
      this.lastSuccessAt = new Date(nowMs).toISOString();
      this.lastLatencyMs = latency;
      this.lastError = null;
      const results = [];
      for (const item of parsed.data.ac) {
        const normalized = normalizeAdsbAircraft(item, nowMs);
        if (normalized) {
          results.push(normalized);
        }
      }
      return results;
    });
  }
  async fetchByViewport(query) {
    const dist = Math.min(250, Math.max(25, Math.round(query.radiusNm)));
    const lat = Number(query.lat.toFixed(3));
    const lon = Number(query.lon.toFixed(3));
    return this.requestAndParse(
      `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${dist}`
    );
  }
  async fetchByHex(icao24) {
    const clean = encodeURIComponent(icao24.trim().toLowerCase());
    const list = await this.requestAndParse(
      `https://api.adsb.lol/v2/hex/${clean}`
    );
    return list[0] ?? null;
  }
  async fetchByQuery(query) {
    const clean = query.trim().toUpperCase();
    if (!clean) return [];
    if (/^[A-F0-9]{6}$/i.test(clean)) {
      const byHex = await this.fetchByHex(clean).catch(() => null);
      if (byHex) return [byHex];
    }
    const [byCallsign, byReg] = await Promise.all([
      this.requestAndParse(
        `https://api.adsb.lol/v2/callsign/${encodeURIComponent(clean)}`
      ).catch(() => []),
      this.requestAndParse(
        `https://api.adsb.lol/v2/reg/${encodeURIComponent(clean)}`
      ).catch(() => [])
    ]);
    const dedup = /* @__PURE__ */ new Map();
    for (const ac of [...byCallsign, ...byReg]) {
      dedup.set(ac.icao24, ac);
    }
    return Array.from(dedup.values());
  }
  async fetchVerifiedRoute(callsign, lat, lon) {
    if (!callsign || this.isRateLimited()) return null;
    try {
      const res = await fetchJsonWithTimeout(
        "https://api.adsb.lol/api/0/routeset",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            planes: [{ callsign: callsign.trim().toUpperCase(), lat, lng: lon }]
          })
        },
        6e3
      );
      if (!res.ok || !res.data) return null;
      const parsed = adsbRoutesetSchema.safeParse(res.data);
      if (!parsed.success || !parsed.data[0]) return null;
      const entry = parsed.data[0];
      const airports = (entry._airports || []).filter((a) => typeof a.lat === "number" && typeof a.lon === "number").map((a) => ({
        ident: a.icao || a.iata || "UNKNOWN",
        icaoCode: a.icao || null,
        iataCode: a.iata || null,
        name: a.name || a.icao || a.iata || "Unknown Airport",
        type: "airport",
        latitude: a.lat,
        longitude: a.lon,
        elevationFt: null,
        isoCountry: a.countryiso2 || null,
        municipality: a.location || null
      }));
      if (airports.length === 0) return null;
      return {
        callsign: callsign.trim().toUpperCase(),
        origin: airports[0] ?? null,
        destination: airports.length > 1 ? airports[airports.length - 1] : null,
        waypoints: airports,
        source: "adsb.lol"
      };
    } catch {
      return null;
    }
  }
  getHealth() {
    if (this.isRateLimited()) {
      this.status = "rate_limited";
    }
    return {
      id: "adsb.lol",
      name: "ADSB.lol Open ADS-B",
      status: this.status,
      lastSuccessAt: this.lastSuccessAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: "Open Database License (ODbL v1.0)",
      attributionUrl: "https://www.adsb.lol/docs/open-data/api"
    };
  }
};

// server/providers/aviationstack.ts
import { z as z3 } from "zod";
var aviationstackSchema = z3.object({
  data: z3.array(
    z3.object({
      flight_status: z3.string().nullable().optional(),
      flight: z3.object({
        icao: z3.string().nullable().optional(),
        iata: z3.string().nullable().optional()
      }).optional(),
      departure: z3.object({
        icao: z3.string().nullable().optional(),
        iata: z3.string().nullable().optional(),
        airport: z3.string().nullable().optional(),
        terminal: z3.string().nullable().optional(),
        gate: z3.string().nullable().optional(),
        scheduled: z3.string().nullable().optional(),
        actual: z3.string().nullable().optional()
      }).optional(),
      arrival: z3.object({
        icao: z3.string().nullable().optional(),
        iata: z3.string().nullable().optional(),
        airport: z3.string().nullable().optional(),
        terminal: z3.string().nullable().optional(),
        gate: z3.string().nullable().optional(),
        scheduled: z3.string().nullable().optional(),
        estimated: z3.string().nullable().optional()
      }).optional()
    })
  ).optional().default([])
});
var AviationstackProvider = class {
  constructor() {
    this.lastSuccessAt = null;
    this.lastLatencyMs = null;
    this.lastError = null;
    this.status = process.env.AVIATIONSTACK_API_KEY ? "operational" : "unconfigured";
  }
  isConfigured() {
    return Boolean(process.env.AVIATIONSTACK_API_KEY);
  }
  async lookupFlightRoute(callsign) {
    const apiKey = process.env.AVIATIONSTACK_API_KEY;
    if (!apiKey || !callsign) return null;
    const clean = callsign.trim().toUpperCase();
    try {
      const start = Date.now();
      const url = `http://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(
        apiKey
      )}&flight_icao=${encodeURIComponent(clean)}&limit=1`;
      const res = await fetchJsonWithTimeout(url, {}, 6500);
      this.lastLatencyMs = Date.now() - start;
      if (res.status === 429) {
        this.status = "rate_limited";
        this.lastError = "HTTP 429 Quota/Rate Limit";
        return null;
      }
      if (!res.ok || !res.data) {
        this.status = "degraded";
        this.lastError = `HTTP ${res.status}`;
        return null;
      }
      const parsed = aviationstackSchema.safeParse(res.data);
      if (!parsed.success || !parsed.data.data[0]) return null;
      this.status = "operational";
      this.lastSuccessAt = (/* @__PURE__ */ new Date()).toISOString();
      this.lastError = null;
      const flight = parsed.data.data[0];
      const depCode = flight.departure?.icao || flight.departure?.iata;
      const arrCode = flight.arrival?.icao || flight.arrival?.iata;
      const origin = depCode ? airportService.findByCode(depCode) : null;
      const destination = arrCode ? airportService.findByCode(arrCode) : null;
      if (!origin && !destination) return null;
      const waypoints = [origin, destination].filter(
        (x) => x !== null
      );
      return {
        callsign: clean,
        origin,
        destination,
        waypoints,
        source: "aviationstack",
        scheduledDeparture: flight.departure?.scheduled ?? null,
        actualDeparture: flight.departure?.actual ?? null,
        scheduledArrival: flight.arrival?.scheduled ?? null,
        estimatedArrival: flight.arrival?.estimated ?? null,
        departureTerminal: flight.departure?.terminal ?? null,
        departureGate: flight.departure?.gate ?? null,
        arrivalTerminal: flight.arrival?.terminal ?? null,
        arrivalGate: flight.arrival?.gate ?? null,
        flightStatus: flight.flight_status ?? null
      };
    } catch (err) {
      this.status = "degraded";
      this.lastError = err instanceof Error ? err.message : "Aviationstack request failed";
      return null;
    }
  }
  getHealth() {
    return {
      id: "aviationstack",
      name: "Aviationstack (Optional)",
      status: this.isConfigured() ? this.status : "unconfigured",
      lastSuccessAt: this.lastSuccessAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: "Commercial / Free Tier Non-Commercial API Terms",
      attributionUrl: "https://aviationstack.com/pricing"
    };
  }
};
var aviationstackProvider = new AviationstackProvider();

// server/providers/openSky.ts
import { z as z4 } from "zod";
var openSkyResponseSchema = z4.object({
  time: z4.number(),
  states: z4.array(z4.array(z4.unknown())).nullable()
});
var openSkyTrackSchema = z4.object({
  icao24: z4.string(),
  callsign: z4.string().nullable().optional(),
  path: z4.array(z4.array(z4.unknown())).optional().default([])
});
var OpenSkyProvider = class {
  constructor() {
    this.id = "opensky";
    this.status = "operational";
    this.lastSuccessAt = null;
    this.lastLatencyMs = null;
    this.lastError = null;
    this.rateLimitUntil = 0;
    this.networkCooldownUntil = 0;
    this.cachedToken = null;
  }
  resolveCredentials() {
    if (process.env.OPENSKY_CLIENT_ID && process.env.OPENSKY_CLIENT_SECRET) {
      return {
        clientId: process.env.OPENSKY_CLIENT_ID,
        clientSecret: process.env.OPENSKY_CLIENT_SECRET
      };
    }
    if (process.env.OPENSKY_CREDENTIALS_JSON) {
      try {
        const parsed = JSON.parse(process.env.OPENSKY_CREDENTIALS_JSON);
        if (parsed.clientId && parsed.clientSecret) {
          return {
            clientId: parsed.clientId,
            clientSecret: parsed.clientSecret
          };
        }
      } catch {
        console.warn("Invalid OPENSKY_CREDENTIALS_JSON format");
      }
    }
    return null;
  }
  isTemporarilyUnavailable() {
    const now = Date.now();
    return now < this.rateLimitUntil || now < this.networkCooldownUntil;
  }
  async getAuthHeaders() {
    const creds = this.resolveCredentials();
    if (!creds || Date.now() < this.networkCooldownUntil) return {};
    const { clientId, clientSecret } = creds;
    if (this.cachedToken && this.cachedToken.expiresAt > Date.now() + 3e4) {
      return { Authorization: `Bearer ${this.cachedToken.token}` };
    }
    try {
      const body = new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret
      });
      const res = await fetch(
        "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
          signal: AbortSignal.timeout(2500)
        }
      );
      if (res.ok) {
        const json = await res.json();
        if (json.access_token) {
          this.cachedToken = {
            token: json.access_token,
            expiresAt: Date.now() + (json.expires_in || 1500) * 1e3
          };
          return { Authorization: `Bearer ${this.cachedToken.token}` };
        }
      }
    } catch {
      this.networkCooldownUntil = Date.now() + 12e4;
      this.status = "degraded";
      this.lastError = "Upstream auth timeout";
    }
    return {};
  }
  normalizeStateRow(row, nowSec) {
    const icao24 = typeof row[0] === "string" ? row[0].trim().toLowerCase() : "";
    const lon = typeof row[5] === "number" ? row[5] : null;
    const lat = typeof row[6] === "number" ? row[6] : null;
    if (!icao24 || lat === null || lon === null) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    const callsign = typeof row[1] === "string" ? row[1].trim().toUpperCase() || null : null;
    const lastContact = typeof row[4] === "number" ? row[4] : nowSec;
    const baroAltM = typeof row[7] === "number" ? row[7] : null;
    const geoAltM = typeof row[13] === "number" ? row[13] : null;
    const onGround = Boolean(row[8]);
    const velocityMs = typeof row[9] === "number" ? row[9] : null;
    const trueTrack = typeof row[10] === "number" ? row[10] : null;
    const verticalRateMs = typeof row[11] === "number" ? row[11] : null;
    const squawk = typeof row[14] === "string" ? row[14].trim() : null;
    const catCode = typeof row[17] === "number" ? row[17] : null;
    const altMeters = baroAltM ?? geoAltM;
    const altitudeFt = altMeters !== null ? Math.round(altMeters * 3.28084) : onGround ? 0 : null;
    const emitterCategory = catCode === 8 ? "A7" : catCode !== null ? `OS${catCode}` : null;
    return {
      icao24,
      callsign,
      registration: null,
      aircraftType: null,
      operator: resolveOperatorFromCallsign(callsign),
      latitude: lat,
      longitude: lon,
      altitudeFt,
      groundSpeedKts: velocityMs !== null ? Math.round(velocityMs * 1.94384) : null,
      headingDeg: trueTrack !== null ? Math.round(trueTrack) : null,
      verticalRateFpm: verticalRateMs !== null ? Math.round(verticalRateMs * 196.85) : null,
      squawk,
      onGround,
      emitterCategory,
      aircraftClass: classifyAircraft({
        emitterCategory,
        aircraftType: null,
        callsign
      }),
      lastObservedAt: new Date(lastContact * 1e3).toISOString(),
      seenSeconds: Math.max(0, Math.round(nowSec - lastContact)),
      provider: "opensky"
    };
  }
  async fetchStatesUrl(url) {
    if (this.isTemporarilyUnavailable()) {
      throw new Error("OpenSky cooldown active");
    }
    const start = Date.now();
    const headers = await this.getAuthHeaders();
    if (Date.now() < this.networkCooldownUntil) {
      throw new Error("OpenSky upstream unreachable");
    }
    let res;
    try {
      res = await fetchJsonWithTimeout(url, { headers }, 3500);
    } catch {
      this.status = "degraded";
      this.networkCooldownUntil = Date.now() + 12e4;
      this.lastError = "Upstream timeout";
      throw new Error(this.lastError);
    }
    const latency = Date.now() - start;
    if (res.status === 429) {
      this.status = "rate_limited";
      this.rateLimitUntil = Date.now() + (res.retryAfter || 60) * 1e3;
      this.lastError = "HTTP 429 Rate Limit Exceeded";
      throw new Error(this.lastError);
    }
    if (!res.ok || !res.data) {
      this.status = "degraded";
      this.lastError = `HTTP ${res.status}`;
      throw new Error(`OpenSky returned status ${res.status}`);
    }
    const parsed = openSkyResponseSchema.safeParse(res.data);
    if (!parsed.success) {
      this.status = "degraded";
      this.lastError = "Invalid OpenSky response";
      throw new Error(this.lastError);
    }
    this.status = "operational";
    this.lastSuccessAt = (/* @__PURE__ */ new Date()).toISOString();
    this.lastLatencyMs = latency;
    this.lastError = null;
    const states = parsed.data.states || [];
    const results = [];
    for (const row of states) {
      const item = this.normalizeStateRow(row, parsed.data.time);
      if (item) results.push(item);
    }
    return results;
  }
  async fetchByViewport(query) {
    const lamin = Math.max(-90, query.lamin).toFixed(3);
    const lomin = Math.max(-180, query.lomin).toFixed(3);
    const lamax = Math.min(90, query.lamax).toFixed(3);
    const lomax = Math.min(180, query.lomax).toFixed(3);
    return this.fetchStatesUrl(
      `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`
    );
  }
  async fetchByHex(icao24) {
    const clean = encodeURIComponent(icao24.trim().toLowerCase());
    const list = await this.fetchStatesUrl(
      `https://opensky-network.org/api/states/all?icao24=${clean}`
    );
    return list[0] ?? null;
  }
  async fetchByQuery(_query) {
    return [];
  }
  async fetchTrack(icao24) {
    if (this.isTemporarilyUnavailable()) return [];
    try {
      const headers = await this.getAuthHeaders();
      if (this.isTemporarilyUnavailable()) return [];
      const clean = encodeURIComponent(icao24.trim().toLowerCase());
      const res = await fetchJsonWithTimeout(
        `https://opensky-network.org/api/tracks/all?icao24=${clean}&time=0`,
        { headers },
        3e3
      );
      if (!res.ok || !res.data) return [];
      const parsed = openSkyTrackSchema.safeParse(res.data);
      if (!parsed.success) return [];
      return parsed.data.path.map((pt) => {
        const ts = typeof pt[0] === "number" ? pt[0] : null;
        const lat = typeof pt[1] === "number" ? pt[1] : null;
        const lon = typeof pt[2] === "number" ? pt[2] : null;
        const altM = typeof pt[3] === "number" ? pt[3] : null;
        const heading = typeof pt[4] === "number" ? pt[4] : null;
        if (ts === null || lat === null || lon === null) return null;
        return {
          latitude: lat,
          longitude: lon,
          altitudeFt: altM !== null ? Math.round(altM * 3.28084) : null,
          groundSpeedKts: null,
          headingDeg: heading !== null ? Math.round(heading) : null,
          observedAt: new Date(ts * 1e3).toISOString(),
          provider: "opensky"
        };
      }).filter((x) => x !== null);
    } catch {
      this.networkCooldownUntil = Date.now() + 12e4;
      this.status = "degraded";
      this.lastError = "Track upstream timeout";
      return [];
    }
  }
  getHealth() {
    if (Date.now() < this.rateLimitUntil) {
      this.status = "rate_limited";
    }
    return {
      id: "opensky",
      name: "OpenSky Network",
      status: this.status,
      lastSuccessAt: this.lastSuccessAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: "Non-Commercial Research & Personal Use License",
      attributionUrl: "https://openskynetwork.github.io/opensky-api/"
    };
  }
};

// server/services/enrichment.ts
import { z as z5 } from "zod";
var planespottersSchema = z5.object({
  photos: z5.array(
    z5.object({
      thumbnail: z5.object({
        src: z5.string()
      }).optional(),
      thumbnail_large: z5.object({
        src: z5.string()
      }).optional(),
      link: z5.string().optional(),
      photographer: z5.string().optional().nullable()
    })
  ).optional().default([])
});
var airportDataThumbSchema = z5.object({
  status: z5.number().optional(),
  data: z5.array(
    z5.object({
      image: z5.string().optional(),
      link: z5.string().optional(),
      photographer: z5.string().optional().nullable()
    })
  ).optional().default([])
});
var hexDbAircraftSchema = z5.object({
  Registration: z5.string().optional().nullable(),
  Manufacturer: z5.string().optional().nullable(),
  ICAOTypeCode: z5.string().optional().nullable(),
  Type: z5.string().optional().nullable(),
  RegisteredOwners: z5.string().optional().nullable()
});
var hexDbRouteSchema = z5.object({
  flight: z5.string().optional(),
  route: z5.string().optional()
});
async function fetchAircraftPhoto(icao24, registration) {
  const cleanHex = icao24.trim().toLowerCase();
  if (!cleanHex) return null;
  const cacheKey = `photo:v1:${cleanHex}`;
  const cached = await cacheService.get(
    cacheKey
  );
  if (cached) {
    return "none" in cached ? null : cached;
  }
  try {
    const res = await fetchJsonWithTimeout(
      `https://api.planespotters.net/pub/photos/hex/${encodeURIComponent(
        cleanHex
      )}`,
      {},
      3500
    );
    if (res.ok && res.data) {
      const parsed = planespottersSchema.safeParse(res.data);
      const first = parsed.success ? parsed.data.photos[0] : void 0;
      const src = first?.thumbnail_large?.src || first?.thumbnail?.src;
      if (first && src) {
        const photo = {
          imageUrl: src,
          thumbnailUrl: first.thumbnail?.src || null,
          link: first.link || `https://www.planespotters.net/hex/${cleanHex}`,
          photographer: first.photographer || null,
          source: "planespotters.net"
        };
        await cacheService.set(cacheKey, photo, 1800);
        return photo;
      }
    }
  } catch {
  }
  if (registration && registration.trim().length >= 3) {
    try {
      const res = await fetchJsonWithTimeout(
        `https://api.planespotters.net/pub/photos/reg/${encodeURIComponent(
          registration.trim().toUpperCase()
        )}`,
        {},
        3e3
      );
      if (res.ok && res.data) {
        const parsed = planespottersSchema.safeParse(res.data);
        const first = parsed.success ? parsed.data.photos[0] : void 0;
        const src = first?.thumbnail_large?.src || first?.thumbnail?.src;
        if (first && src) {
          const photo = {
            imageUrl: src,
            thumbnailUrl: first.thumbnail?.src || null,
            link: first.link || `https://www.planespotters.net/search?q=${encodeURIComponent(
              registration
            )}`,
            photographer: first.photographer || null,
            source: "planespotters.net"
          };
          await cacheService.set(cacheKey, photo, 1800);
          return photo;
        }
      }
    } catch {
    }
  }
  try {
    const res = await fetchJsonWithTimeout(
      `https://airport-data.com/api/ac_thumb.json?m=${encodeURIComponent(
        cleanHex
      )}&n=1`,
      {},
      3e3
    );
    if (res.ok && res.data) {
      const parsed = airportDataThumbSchema.safeParse(res.data);
      const first = parsed.success ? parsed.data.data[0] : void 0;
      if (first?.image) {
        const photo = {
          imageUrl: first.image,
          thumbnailUrl: first.image,
          link: first.link || `https://airport-data.com/aircraft/photo/${encodeURIComponent(
            cleanHex
          )}`,
          photographer: first.photographer || null,
          source: "airport-data.com"
        };
        await cacheService.set(cacheKey, photo, 1800);
        return photo;
      }
    }
  } catch {
  }
  await cacheService.set(cacheKey, { none: true }, 300);
  return null;
}
async function fetchHexDbAirframe(icao24) {
  const cleanHex = icao24.trim().toLowerCase();
  if (!cleanHex) return null;
  const cacheKey = `hexdb:ac:v1:${cleanHex}`;
  const cached = await cacheService.get(
    cacheKey
  );
  if (cached) {
    return "none" in cached ? null : cached;
  }
  try {
    const res = await fetchJsonWithTimeout(
      `https://hexdb.io/api/v1/aircraft/${encodeURIComponent(cleanHex)}`,
      {},
      2800
    );
    if (res.ok && res.data) {
      const parsed = hexDbAircraftSchema.safeParse(res.data);
      if (parsed.success) {
        const d = parsed.data;
        const mfr = d.Manufacturer?.trim() || null;
        const model = d.Type?.trim() || null;
        const info = {
          registration: d.Registration?.trim().toUpperCase() || null,
          manufacturer: mfr,
          aircraftType: d.ICAOTypeCode?.trim().toUpperCase() || null,
          aircraftDescription: mfr && model ? model.toLowerCase().startsWith(mfr.toLowerCase()) ? model : `${mfr} ${model}` : model || mfr,
          registeredOwner: d.RegisteredOwners?.trim() || null
        };
        await cacheService.set(cacheKey, info, 3600);
        return info;
      }
    }
  } catch {
  }
  await cacheService.set(cacheKey, { none: true }, 300);
  return null;
}
async function fetchHexDbRoute(callsign) {
  const clean = callsign.trim().toUpperCase();
  if (!clean) return null;
  const cacheKey = `hexdb:route:v1:${clean}`;
  const cached = await cacheService.get(
    cacheKey
  );
  if (cached) {
    return "none" in cached ? null : cached;
  }
  try {
    await airportService.ensureLoaded();
    const res = await fetchJsonWithTimeout(
      `https://hexdb.io/api/v1/route/icao/${encodeURIComponent(clean)}`,
      {},
      2800
    );
    if (res.ok && res.data) {
      const parsed = hexDbRouteSchema.safeParse(res.data);
      const rawRoute = parsed.success ? parsed.data.route : void 0;
      if (rawRoute && rawRoute.includes("-")) {
        const parts = rawRoute.split("-").map((p) => p.trim().toUpperCase()).filter(Boolean);
        if (parts.length >= 2) {
          const origin = airportService.findByCode(parts[0]);
          const destination = airportService.findByCode(parts[parts.length - 1]);
          if (origin || destination) {
            const waypoints = [origin, destination].filter(
              (x) => x !== null
            );
            const route = {
              callsign: clean,
              origin,
              destination,
              waypoints,
              source: "hexdb.io"
            };
            await cacheService.set(cacheKey, route, 600);
            return route;
          }
        }
      }
    }
  } catch {
  }
  await cacheService.set(cacheKey, { none: true }, 180);
  return null;
}
function computeFlightProgress(aircraft, route, track) {
  if (!aircraft) return null;
  const observedStartUtc = track[0]?.observedAt ?? null;
  let observedDurationMinutes = null;
  if (observedStartUtc) {
    const diffMs = Date.parse(aircraft.lastObservedAt) - Date.parse(observedStartUtc);
    if (Number.isFinite(diffMs) && diffMs >= 0) {
      observedDurationMinutes = Math.round(diffMs / 6e4);
    }
  }
  if (!route?.origin || !route?.destination) {
    return {
      totalDistanceNm: null,
      flownDistanceNm: null,
      remainingDistanceNm: null,
      progressPercent: null,
      estimatedRemainingMinutes: null,
      estimatedArrivalUtc: null,
      observedDurationMinutes,
      observedStartUtc
    };
  }
  const totalDist = haversineNm(
    route.origin.latitude,
    route.origin.longitude,
    route.destination.latitude,
    route.destination.longitude
  );
  const distFromOrigin = haversineNm(
    route.origin.latitude,
    route.origin.longitude,
    aircraft.latitude,
    aircraft.longitude
  );
  const distToDest = haversineNm(
    aircraft.latitude,
    aircraft.longitude,
    route.destination.latitude,
    route.destination.longitude
  );
  const totalDistanceNm = Math.max(1, Math.round(totalDist));
  const remainingDistanceNm = Math.round(distToDest);
  const flownDistanceNm = Math.max(
    0,
    Math.min(totalDistanceNm, Math.round(distFromOrigin))
  );
  const denom = Math.max(1, distFromOrigin + distToDest);
  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round(distFromOrigin / denom * 100))
  );
  let estimatedRemainingMinutes = null;
  let estimatedArrivalUtc = null;
  if (!aircraft.onGround && aircraft.groundSpeedKts !== null && aircraft.groundSpeedKts > 60) {
    estimatedRemainingMinutes = Math.max(
      1,
      Math.round(distToDest / aircraft.groundSpeedKts * 60)
    );
    estimatedArrivalUtc = new Date(
      Date.now() + estimatedRemainingMinutes * 6e4
    ).toISOString();
  }
  return {
    totalDistanceNm,
    flownDistanceNm,
    remainingDistanceNm,
    progressPercent,
    estimatedRemainingMinutes,
    estimatedArrivalUtc,
    observedDurationMinutes,
    observedStartUtc
  };
}

// server/services/collector.ts
var GLOBAL_HUBS = [
  { name: "Central Europe", lat: 50.03, lon: 8.57, radiusNm: 250 },
  { name: "US Northeast", lat: 40.64, lon: -73.78, radiusNm: 250 },
  { name: "Japan & Korea", lat: 35.55, lon: 139.78, radiusNm: 250 },
  { name: "Brazil Southeast", lat: -23.43, lon: -46.47, radiusNm: 250 },
  { name: "Persian Gulf", lat: 25.25, lon: 55.36, radiusNm: 250 },
  { name: "US West Coast", lat: 33.94, lon: -118.41, radiusNm: 250 },
  { name: "UK & Ireland", lat: 51.47, lon: -0.45, radiusNm: 250 },
  { name: "Southeast Asia", lat: 1.36, lon: 103.99, radiusNm: 250 },
  { name: "South Asia", lat: 28.56, lon: 77.1, radiusNm: 250 },
  { name: "US Midwest", lat: 41.97, lon: -87.9, radiusNm: 250 },
  { name: "Turkey & Eastern Med", lat: 41.27, lon: 28.75, radiusNm: 250 },
  { name: "Oceania & Australia", lat: -33.95, lon: 151.18, radiusNm: 250 },
  { name: "US Southeast", lat: 33.64, lon: -84.42, radiusNm: 250 },
  { name: "Iberia & Western Med", lat: 40.47, lon: -3.57, radiusNm: 250 },
  { name: "East China", lat: 31.14, lon: 121.8, radiusNm: 250 },
  { name: "Colombia & Northern Andes", lat: 4.7, lon: -74.14, radiusNm: 250 },
  { name: "Southern Africa", lat: -26.14, lon: 28.25, radiusNm: 250 },
  { name: "US South Central", lat: 32.89, lon: -97.04, radiusNm: 250 },
  { name: "Italy & Central Med", lat: 41.8, lon: 12.25, radiusNm: 250 },
  { name: "Nordics", lat: 59.65, lon: 17.92, radiusNm: 250 },
  { name: "Egypt & Levant", lat: 30.12, lon: 31.4, radiusNm: 250 },
  { name: "Eastern Canada", lat: 43.68, lon: -79.63, radiusNm: 250 },
  { name: "Argentina & River Plate", lat: -34.82, lon: -58.54, radiusNm: 250 },
  { name: "Pacific Northwest", lat: 47.45, lon: -122.31, radiusNm: 250 },
  { name: "Mexico & Caribbean", lat: 19.44, lon: -99.07, radiusNm: 250 },
  { name: "West Africa", lat: 6.58, lon: 3.32, radiusNm: 250 },
  { name: "East Africa", lat: -1.32, lon: 36.92, radiusNm: 250 },
  { name: "Peru & West Andes", lat: -12.02, lon: -77.11, radiusNm: 250 }
];
var AircraftCollectorService = class {
  constructor() {
    this.adsbLol = new AdsbLolProvider();
    this.adsbFi = new AdsbFiProvider();
    this.openSky = new OpenSkyProvider();
    // Rolling global cache keyed by ICAO24 (updated across viewport & hub sweeps)
    this.globalAircraft = /* @__PURE__ */ new Map();
    // In-memory observed track breadcrumbs per ICAO24 (max 80 points each)
    this.trackHistory = /* @__PURE__ */ new Map();
    // Throttle selective cache persistence of tracked aircraft positions
    this.lastCacheWriteByIcao = /* @__PURE__ */ new Map();
    this.lastSnapshotAt = (/* @__PURE__ */ new Date()).toISOString();
    this.hubPointer = 0;
    this.warmInFlight = null;
    this.sweepInFlight = false;
    this.harvesterStarted = false;
    this.lastProbeAt = 0;
    if (!process.env.VERCEL) {
      this.startBackgroundHarvester();
    }
  }
  startBackgroundHarvester() {
    if (this.harvesterStarted) return;
    this.harvesterStarted = true;
    const timer = setInterval(() => {
      if (this.warmInFlight || this.sweepInFlight) return;
      this.sweepInFlight = true;
      void this.sweepNextHubPair().finally(() => {
        this.sweepInFlight = false;
      });
    }, 1650);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  }
  buildHubQuery(hub) {
    return {
      lat: hub.lat,
      lon: hub.lon,
      radiusNm: hub.radiusNm,
      lamin: hub.lat - 4,
      lomin: hub.lon - 4,
      lamax: hub.lat + 4,
      lomax: hub.lon + 4
    };
  }
  async sweepNextHubPair() {
    const hubA = GLOBAL_HUBS[this.hubPointer % GLOBAL_HUBS.length];
    const hubB = GLOBAL_HUBS[(this.hubPointer + 1) % GLOBAL_HUBS.length];
    const [aOk, bOk] = await Promise.all([
      this.adsbFi.fetchByViewport(this.buildHubQuery(hubA)).then((list) => {
        this.ingestAircraft(list);
        return true;
      }).catch(() => false),
      this.adsbLol.fetchByViewport(this.buildHubQuery(hubB)).then((list) => {
        this.ingestAircraft(list);
        return true;
      }).catch(() => false)
    ]);
    if (!bOk && aOk) {
      this.hubPointer = (this.hubPointer + 1) % GLOBAL_HUBS.length;
    } else {
      this.hubPointer = (this.hubPointer + 2) % GLOBAL_HUBS.length;
    }
  }
  pruneStaleAircraft() {
    const cutoffMs = Date.now() - 180 * 1e3;
    for (const [icao, ac] of this.globalAircraft.entries()) {
      const obsMs = Date.parse(ac.lastObservedAt);
      if (!Number.isFinite(obsMs) || obsMs < cutoffMs) {
        this.globalAircraft.delete(icao);
      }
    }
  }
  ingestAircraft(list) {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    for (const ac of list) {
      const existing = this.globalAircraft.get(ac.icao24);
      const merged = existing ? {
        ...ac,
        callsign: ac.callsign || existing.callsign,
        registration: ac.registration || existing.registration,
        aircraftType: ac.aircraftType || existing.aircraftType,
        operator: ac.operator || existing.operator,
        originIcao: ac.originIcao || existing.originIcao,
        destinationIcao: ac.destinationIcao || existing.destinationIcao
      } : ac;
      this.globalAircraft.set(ac.icao24, merged);
      const points = this.trackHistory.get(ac.icao24) || [];
      const last = points[points.length - 1];
      const movedEnough = !last || Math.abs(last.latitude - ac.latitude) > 2e-3 || Math.abs(last.longitude - ac.longitude) > 2e-3;
      if (movedEnough) {
        points.push({
          latitude: ac.latitude,
          longitude: ac.longitude,
          altitudeFt: ac.altitudeFt,
          groundSpeedKts: ac.groundSpeedKts,
          headingDeg: ac.headingDeg,
          observedAt: ac.lastObservedAt || nowIso,
          provider: ac.provider
        });
        if (points.length > 80) {
          points.shift();
        }
        this.trackHistory.set(ac.icao24, points);
      }
    }
    if (list.length > 0) {
      this.lastSnapshotAt = nowIso;
    }
  }
  async warmGlobalHubsIfNeeded() {
    if (this.globalAircraft.size > 0) return;
    if (!this.warmInFlight) {
      this.warmInFlight = (async () => {
        const cachedGlobal = await cacheService.get(
          "global:seed:v2"
        );
        if (cachedGlobal && cachedGlobal.length > 0) {
          this.ingestAircraft(cachedGlobal);
          return;
        }
        const seedPairs = [
          [GLOBAL_HUBS[0], GLOBAL_HUBS[1]],
          // Central Europe (adsb.fi) + US Northeast (adsb.lol)
          [GLOBAL_HUBS[2], GLOBAL_HUBS[3]],
          // Japan/Korea (adsb.fi) + Brazil (adsb.lol)
          [GLOBAL_HUBS[4], GLOBAL_HUBS[5]]
          // Persian Gulf (adsb.fi) + US West (adsb.lol)
        ];
        this.hubPointer = 6;
        for (const [fiHub, lolHub] of seedPairs) {
          await Promise.all([
            this.adsbFi.fetchByViewport(this.buildHubQuery(fiHub)).then((list) => this.ingestAircraft(list)).catch(() => {
            }),
            this.adsbLol.fetchByViewport(this.buildHubQuery(lolHub)).then((list) => this.ingestAircraft(list)).catch(() => {
            })
          ]);
        }
        if (this.globalAircraft.size > 0) {
          await cacheService.set(
            "global:seed:v2",
            Array.from(this.globalAircraft.values()).slice(0, 3e3),
            20
          );
        }
      })().finally(() => {
        this.warmInFlight = null;
      });
    }
    await this.warmInFlight;
  }
  async getAircraftForViewport(params) {
    this.pruneStaleAircraft();
    const centerLat = Math.max(
      -85,
      Math.min(85, (params.lamin + params.lamax) / 2)
    );
    const centerLon = Math.max(
      -180,
      Math.min(180, (params.lomin + params.lomax) / 2)
    );
    const spanDeg = Math.max(
      Math.abs(params.lamax - params.lamin),
      Math.abs(params.lomax - params.lomin)
    );
    if (this.globalAircraft.size === 0) {
      await this.warmGlobalHubsIfNeeded();
    }
    let fromCache = false;
    if (params.zoom >= 3 && spanDeg < 140) {
      const approxRadiusNm = Math.min(
        250,
        Math.max(45, Math.round(spanDeg * 28))
      );
      const qLat = Math.round(centerLat * 2) / 2;
      const qLon = Math.round(centerLon * 2) / 2;
      const qRad = Math.round(approxRadiusNm / 25) * 25;
      const cacheKey = `vp:${qLat}:${qLon}:${qRad}`;
      const cached = await cacheService.get(cacheKey);
      if (cached) {
        fromCache = true;
        this.ingestAircraft(cached);
      } else {
        const vpQuery = {
          lat: centerLat,
          lon: centerLon,
          radiusNm: approxRadiusNm,
          lamin: params.lamin,
          lomin: params.lomin,
          lamax: params.lamax,
          lomax: params.lomax
        };
        let fetched = [];
        try {
          fetched = await this.adsbFi.fetchByViewport(vpQuery);
        } catch {
          fetched = [];
        }
        if (fetched.length === 0) {
          try {
            fetched = await this.adsbLol.fetchByViewport(vpQuery);
          } catch {
            if (!this.openSky.isTemporarilyUnavailable()) {
              fetched = await this.openSky.fetchByViewport(vpQuery).catch(() => []);
            }
          }
        }
        if (fetched.length > 0) {
          this.ingestAircraft(fetched);
          await cacheService.set(cacheKey, fetched, 8);
        }
      }
    }
    const isGlobalView = params.zoom < 4.5 || spanDeg >= 100;
    let visible;
    if (isGlobalView) {
      visible = Array.from(this.globalAircraft.values());
    } else {
      visible = [];
      for (const ac of this.globalAircraft.values()) {
        const inLat = ac.latitude >= params.lamin - 2 && ac.latitude <= params.lamax + 2;
        const inLon = params.lomin <= params.lomax ? ac.longitude >= params.lomin - 2 && ac.longitude <= params.lomax + 2 : ac.longitude >= params.lomin - 2 || ac.longitude <= params.lomax + 2;
        if (inLat && inLon) {
          visible.push(ac);
        }
      }
    }
    const bounded = visible.slice(0, 15e3);
    const freshnessSeconds = Math.max(
      0,
      Math.round((Date.now() - Date.parse(this.lastSnapshotAt)) / 1e3)
    );
    const stats = {
      visibleCount: bounded.length,
      trackedGlobalCount: this.globalAircraft.size,
      airportsCount: airportService.getCount(),
      freshnessSeconds: Number.isFinite(freshnessSeconds) ? freshnessSeconds : null,
      snapshotTimestamp: this.lastSnapshotAt,
      cacheBackend: cacheService.backend,
      providers: [
        this.adsbLol.getHealth(),
        this.adsbFi.getHealth(),
        this.openSky.getHealth(),
        airportService.getHealth(),
        aviationstackProvider.getHealth()
      ]
    };
    return { aircraft: bounded, stats, fromCache };
  }
  async getAircraftDetails(icao24) {
    const clean = icao24.trim().toLowerCase();
    const cacheKey = `ac:${clean}`;
    const memAc = this.globalAircraft.get(clean);
    const memAgeMs = memAc ? Date.now() - Date.parse(memAc.lastObservedAt) : Infinity;
    let aircraft = memAc && memAgeMs < 12e3 ? memAc : await cacheService.get(cacheKey) ?? null;
    if (!aircraft) {
      aircraft = await this.adsbFi.fetchByHex(clean).catch(() => null) || await this.adsbLol.fetchByHex(clean).catch(() => null) || (!this.openSky.isTemporarilyUnavailable() ? await this.openSky.fetchByHex(clean).catch(() => null) : null) || memAc || null;
      if (aircraft) {
        this.ingestAircraft([aircraft]);
        await cacheService.set(cacheKey, aircraft, 6);
      }
    }
    if (aircraft) {
      this.recordTrackedPosition(aircraft).catch(() => {
      });
    }
    const memTrack = this.trackHistory.get(clean) || [];
    const cachedTrackPromise = cacheService.backend === "upstash-redis" ? cacheService.get(`track_obs:${clean}`).then((pts) => Array.isArray(pts) ? pts : []).catch(() => []) : Promise.resolve([]);
    const openSkyTrackPromise = memTrack.length < 3 && !this.openSky.isTemporarilyUnavailable() ? (async () => {
      const cachedTrack = await cacheService.get(
        `track:${clean}`
      );
      if (cachedTrack) return cachedTrack;
      const fetched = await this.openSky.fetchTrack(clean).catch(() => []);
      if (fetched.length > 0) {
        await cacheService.set(`track:${clean}`, fetched, 30);
      }
      return fetched;
    })() : Promise.resolve([]);
    const routePromise = aircraft?.callsign ? (async () => {
      const cs = aircraft.callsign;
      const routeCacheKey = `route:${cs}`;
      const cachedRoute = await cacheService.get(
        routeCacheKey
      );
      if (cachedRoute) return cachedRoute;
      let resolved = await this.adsbLol.fetchVerifiedRoute(
        cs,
        aircraft.latitude,
        aircraft.longitude
      );
      if (!resolved && aviationstackProvider.isConfigured()) {
        resolved = await aviationstackProvider.lookupFlightRoute(cs);
      }
      if (!resolved) {
        resolved = await fetchHexDbRoute(cs);
      }
      if (resolved) {
        await cacheService.set(routeCacheKey, resolved, 300);
      }
      return resolved;
    })() : Promise.resolve(null);
    const airframePromise = fetchHexDbAirframe(clean);
    const photoPromise = fetchAircraftPhoto(clean, aircraft?.registration);
    const [cachedObsTrack, openSkyTrack, route, airframe, photo] = await Promise.all([
      cachedTrackPromise,
      openSkyTrackPromise,
      routePromise,
      airframePromise,
      photoPromise
    ]);
    const mergedMap = /* @__PURE__ */ new Map();
    for (const pt of [...openSkyTrack, ...cachedObsTrack, ...memTrack]) {
      const key = `${pt.observedAt.slice(0, 19)}:${pt.latitude.toFixed(
        4
      )}:${pt.longitude.toFixed(4)}`;
      mergedMap.set(key, pt);
    }
    const track = Array.from(mergedMap.values()).sort(
      (a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt)
    );
    if (aircraft) {
      aircraft = {
        ...aircraft,
        registration: aircraft.registration || airframe?.registration || null,
        aircraftType: aircraft.aircraftType || airframe?.aircraftType || null,
        aircraftDescription: aircraft.aircraftDescription || airframe?.aircraftDescription || null,
        manufacturer: aircraft.manufacturer || airframe?.manufacturer || null,
        registeredOwner: aircraft.registeredOwner || airframe?.registeredOwner || null,
        operator: aircraft.operator || airframe?.registeredOwner || null,
        originIcao: route?.origin?.icaoCode || route?.origin?.ident || aircraft.originIcao || null,
        destinationIcao: route?.destination?.icaoCode || route?.destination?.ident || aircraft.destinationIcao || null
      };
    }
    const progress = computeFlightProgress(aircraft, route, track);
    return { aircraft, track, route, photo, progress };
  }
  async recordTrackedPosition(ac) {
    if (cacheService.backend !== "upstash-redis") return;
    const now = Date.now();
    const lastWrite = this.lastCacheWriteByIcao.get(ac.icao24) || 0;
    if (now - lastWrite < 15e3) return;
    this.lastCacheWriteByIcao.set(ac.icao24, now);
    try {
      const points = this.trackHistory.get(ac.icao24) || [];
      if (points.length > 0) {
        await cacheService.set(`track_obs:${ac.icao24}`, points.slice(-80), 3600);
      }
    } catch (err) {
      console.warn("Could not cache tracked position:", err);
    }
  }
  async searchAll(query) {
    const q = query.trim();
    if (!q) {
      return {
        aircraft: Array.from(this.globalAircraft.values()).slice(0, 15),
        airports: await airportService.searchAirports("", 10)
      };
    }
    const qLower = q.toLowerCase();
    const localMatches = [];
    for (const ac of this.globalAircraft.values()) {
      if (ac.icao24.includes(qLower) || ac.callsign?.toLowerCase().includes(qLower) || ac.registration?.toLowerCase().includes(qLower) || ac.aircraftType?.toLowerCase().includes(qLower) || ac.operator?.toLowerCase().includes(qLower)) {
        localMatches.push(ac);
      }
    }
    const [fiAircraft, lolAircraft, airports] = await Promise.all([
      this.adsbFi.fetchByQuery(q).catch(() => []),
      this.adsbLol.fetchByQuery(q).catch(() => []),
      airportService.searchAirports(q, 15)
    ]);
    const remoteAircraft = [...fiAircraft, ...lolAircraft];
    if (remoteAircraft.length > 0) {
      this.ingestAircraft(remoteAircraft);
    }
    const dedup = /* @__PURE__ */ new Map();
    for (const ac of [...remoteAircraft, ...localMatches]) {
      dedup.set(ac.icao24, ac);
    }
    return {
      aircraft: Array.from(dedup.values()).slice(0, 30),
      airports
    };
  }
  async getAirportTraffic(ident) {
    await airportService.ensureLoaded();
    const airport = airportService.findByCode(ident);
    if (!airport) {
      return { airport: null, nearby: [] };
    }
    const cacheKey = `ap_traffic:${airport.ident}`;
    let liveList = await cacheService.get(cacheKey);
    if (!liveList) {
      liveList = await this.adsbLol.fetchByViewport({
        lat: airport.latitude,
        lon: airport.longitude,
        radiusNm: 65,
        lamin: airport.latitude - 1.2,
        lomin: airport.longitude - 1.2,
        lamax: airport.latitude + 1.2,
        lomax: airport.longitude + 1.2
      }).catch(() => []);
      if (liveList.length > 0) {
        this.ingestAircraft(liveList);
        await cacheService.set(cacheKey, liveList, 10);
      }
    }
    const nearby = liveList.map((ac) => {
      const dist = haversineNm(
        airport.latitude,
        airport.longitude,
        ac.latitude,
        ac.longitude
      );
      const bearingToAp = bearingDeg(
        ac.latitude,
        ac.longitude,
        airport.latitude,
        airport.longitude
      );
      const bearingFromAp = (bearingToAp + 180) % 360;
      let movement = "overflying";
      if (ac.onGround || (ac.groundSpeedKts ?? 100) < 40 && dist < 3) {
        movement = "ground";
      } else if (ac.headingDeg !== null && dist <= 55) {
        const towardDiff = angleDiffDeg(ac.headingDeg, bearingToAp);
        const awayDiff = angleDiffDeg(ac.headingDeg, bearingFromAp);
        const alt = ac.altitudeFt ?? 2e4;
        const vRate = ac.verticalRateFpm ?? 0;
        if (towardDiff <= 45 && (vRate < -150 || alt < 14e3)) {
          movement = "approaching";
        } else if (awayDiff <= 50 && (vRate > 200 || alt < 16e3 && dist < 35)) {
          movement = "departing";
        }
      }
      return {
        ...ac,
        distanceNm: Number(dist.toFixed(1)),
        movement
      };
    }).filter((a) => a.distanceNm <= 65).sort((a, b) => a.distanceNm - b.distanceNm);
    return { airport, nearby };
  }
  async runHeartbeatCheck() {
    const now = Date.now();
    if (now - this.lastProbeAt > 12e3) {
      this.lastProbeAt = now;
      const adsbHealth = this.adsbLol.getHealth();
      const adsbAgeMs = adsbHealth.lastSuccessAt ? now - Date.parse(adsbHealth.lastSuccessAt) : Infinity;
      const fiHealth = this.adsbFi.getHealth();
      const fiAgeMs = fiHealth.lastSuccessAt ? now - Date.parse(fiHealth.lastSuccessAt) : Infinity;
      await Promise.all([
        adsbAgeMs > 15e3 ? this.adsbLol.fetchByViewport({
          lat: 40.64,
          lon: -73.78,
          radiusNm: 45,
          lamin: 39.8,
          lomin: -74.6,
          lamax: 41.4,
          lomax: -72.9
        }).then((list) => {
          if (list.length > 0) this.ingestAircraft(list);
        }).catch(() => {
        }) : Promise.resolve(),
        fiAgeMs > 15e3 ? this.adsbFi.fetchByViewport({
          lat: 50.03,
          lon: 8.57,
          radiusNm: 45,
          lamin: 49.2,
          lomin: 7.5,
          lamax: 50.8,
          lomax: 9.5
        }).then((list) => {
          if (list.length > 0) this.ingestAircraft(list);
        }).catch(() => {
        }) : Promise.resolve(),
        !this.openSky.isTemporarilyUnavailable() ? this.openSky.fetchByHex("3c6444").catch(() => null) : Promise.resolve(),
        airportService.getCount() === 0 ? airportService.ensureLoaded().catch(() => {
        }) : Promise.resolve()
      ]);
    }
    return this.getSystemStatus();
  }
  getSystemStatus() {
    this.pruneStaleAircraft();
    const freshnessSeconds = Math.max(
      0,
      Math.round((Date.now() - Date.parse(this.lastSnapshotAt)) / 1e3)
    );
    return {
      visibleCount: this.globalAircraft.size,
      trackedGlobalCount: this.globalAircraft.size,
      airportsCount: airportService.getCount(),
      freshnessSeconds: Number.isFinite(freshnessSeconds) ? freshnessSeconds : null,
      snapshotTimestamp: this.lastSnapshotAt,
      cacheBackend: cacheService.backend,
      providers: [
        this.adsbLol.getHealth(),
        this.adsbFi.getHealth(),
        this.openSky.getHealth(),
        airportService.getHealth(),
        aviationstackProvider.getHealth()
      ]
    };
  }
};
var collectorService = new AircraftCollectorService();

// server/app.ts
var app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "256kb" }));
var publicRateLimiter = createRateLimiter({
  windowMs: 6e4,
  maxRequests: 120,
  keyPrefix: "public"
});
var viewportQuerySchema = z6.object({
  lamin: z6.coerce.number().min(-90).max(90).default(-60),
  lomin: z6.coerce.number().min(-180).max(180).default(-180),
  lamax: z6.coerce.number().min(-90).max(90).default(75),
  lomax: z6.coerce.number().min(-180).max(180).default(180),
  zoom: z6.coerce.number().min(0).max(22).default(3)
});
var airportBoundsSchema = z6.object({
  lamin: z6.coerce.number().min(-90).max(90).default(-60),
  lomin: z6.coerce.number().min(-180).max(180).default(-180),
  lamax: z6.coerce.number().min(-90).max(90).default(75),
  lomax: z6.coerce.number().min(-180).max(180).default(180),
  zoom: z6.coerce.number().min(0).max(22).default(3)
});
app.get("/api/health", publicRateLimiter, async (req, res) => {
  try {
    const shouldProbe = req.query.probe === "1" || req.query.probe === "true";
    const stats = shouldProbe ? await collectorService.runHeartbeatCheck() : collectorService.getSystemStatus();
    res.json({
      ok: true,
      checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
      stats
    });
  } catch (err) {
    console.error("Error in GET /api/health:", err);
    res.status(500).json({ ok: false, error: "Failed to inspect provider health" });
  }
});
app.get("/api/aircraft", publicRateLimiter, async (req, res) => {
  const parsed = viewportQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid viewport bounds" });
  }
  try {
    const result = await collectorService.getAircraftForViewport(parsed.data);
    res.json(result);
  } catch (err) {
    console.error("Error in GET /api/aircraft:", err);
    res.status(502).json({
      error: "Unable to fetch live aircraft telemetry from upstream providers."
    });
  }
});
app.get("/api/aircraft/:icao24", publicRateLimiter, async (req, res) => {
  const icao24 = String(req.params.icao24 || "").trim().toLowerCase();
  if (!/^[a-f0-9]{4,8}$/.test(icao24)) {
    return res.status(400).json({ error: "Invalid ICAO24 identifier" });
  }
  try {
    const details = await collectorService.getAircraftDetails(icao24);
    if (!details.aircraft && details.track.length === 0) {
      return res.status(404).json({ error: "Aircraft not currently observed on ADS-B feeds" });
    }
    res.json(details);
  } catch (err) {
    console.error("Error in GET /api/aircraft/:icao24:", err);
    res.status(502).json({ error: "Failed to retrieve aircraft telemetry." });
  }
});
app.get("/api/search", publicRateLimiter, async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.slice(0, 80) : "";
  try {
    const results = await collectorService.searchAll(q);
    res.json(results);
  } catch (err) {
    console.error("Error in GET /api/search:", err);
    res.status(500).json({ error: "Search failed. Please try again." });
  }
});
app.get("/api/airports", publicRateLimiter, async (req, res) => {
  const parsed = airportBoundsSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid airport viewport bounds" });
  }
  try {
    const { lamin, lomin, lamax, lomax, zoom } = parsed.data;
    const majorOnly = zoom < 6.2;
    const limit = zoom < 5 ? 120 : 250;
    const airports = await airportService.getAirportsInBounds(
      lamin,
      lomin,
      lamax,
      lomax,
      limit,
      majorOnly
    );
    res.json({
      airports,
      totalAvailable: airportService.getCount()
    });
  } catch (err) {
    console.error("Error in GET /api/airports:", err);
    res.status(500).json({ error: "Failed to load airport directory." });
  }
});
app.get("/api/airports/:ident", publicRateLimiter, async (req, res) => {
  const ident = String(req.params.ident || "").trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,10}$/.test(ident)) {
    return res.status(400).json({ error: "Invalid airport code" });
  }
  try {
    const data = await collectorService.getAirportTraffic(ident);
    if (!data.airport) {
      return res.status(404).json({ error: "Airport not found in directory" });
    }
    res.json(data);
  } catch (err) {
    console.error("Error in GET /api/airports/:ident:", err);
    res.status(500).json({ error: "Failed to load airport traffic." });
  }
});
var MAJOR_SITEMAP_AIRPORTS = [
  "KJFK",
  "KLAX",
  "KORD",
  "KATL",
  "EGLL",
  "LFPG",
  "EHAM",
  "EDDF",
  "OMDB",
  "WSSS",
  "VHHH",
  "RJTT",
  "VIDP",
  "VABB",
  "YSSY",
  "SBGR"
];
function resolvePublicBaseUrl(req) {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured && configured.startsWith("http")) {
    return configured;
  }
  const host = req.get("x-forwarded-host") || req.get("host");
  if (host) {
    const protoHeader = req.headers["x-forwarded-proto"];
    const proto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader?.split(",")[0]?.trim() || req.protocol || "https";
    return `${proto}://${host}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "https://flightradar247.vercel.app";
}
app.get("/robots.txt", (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  res.type("text/plain").send(
    `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${baseUrl}/sitemap.xml
`
  );
});
app.get("/sitemap.xml", (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const staticPaths = [
    { path: "/", changefreq: "always", priority: "1.0" },
    { path: "/search", changefreq: "hourly", priority: "0.8" },
    { path: "/about", changefreq: "weekly", priority: "0.8" },
    { path: "/data-sources", changefreq: "weekly", priority: "0.6" },
    { path: "/privacy", changefreq: "monthly", priority: "0.4" },
    { path: "/terms", changefreq: "monthly", priority: "0.4" },
    ...MAJOR_SITEMAP_AIRPORTS.map((code) => ({
      path: `/airport/${code}`,
      changefreq: "hourly",
      priority: "0.7"
    }))
  ];
  const urlsXml = staticPaths.map(
    (entry) => `  <url>
    <loc>${baseUrl}${entry.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  ).join("\n");
  res.type("application/xml").send(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlsXml}
</urlset>
`
  );
});

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  const publicDir = path.resolve(__dirname, "public");
  if (fs.existsSync(publicDir)) {
    app.use(express2.static(publicDir));
  }
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const distIndexPath = path.join(distDir, "index.html");
    const baseHtml = fs.existsSync(distIndexPath) ? fs.readFileSync(distIndexPath, "utf-8") : "";
    app.use(express2.static(distDir, { index: false }));
    app.get("*", (req, res) => {
      if (!baseHtml) {
        return res.sendFile(distIndexPath);
      }
      const baseUrl = resolvePublicBaseUrl(req);
      const cleanPath = req.path === "/" ? "/" : req.path.replace(/\/+$/, "");
      const canonical = `${baseUrl}${cleanPath}`;
      const ogImage = `${baseUrl}/og-cover.jpg`;
      const html = baseHtml.replace(
        /<link rel="canonical" href="[^"]*" \/>/,
        `<link rel="canonical" href="${canonical}" />`
      ).replace(
        /<meta property="og:url" content="[^"]*" \/>/,
        `<meta property="og:url" content="${canonical}" />`
      ).replace(
        /<meta property="og:image" content="[^"]*" \/>/,
        `<meta property="og:image" content="${ogImage}" />`
      ).replace(
        /<meta name="twitter:image" content="[^"]*" \/>/,
        `<meta name="twitter:image" content="${ogImage}" />`
      );
      res.type("text/html").send(html);
    });
  }
  const port = Number(process.env.PORT || 3e3);
  app.listen(port, "0.0.0.0", () => {
    console.log(`flightradar247 server listening on http://0.0.0.0:${port}`);
    airportService.ensureLoaded().catch((err) => {
      console.warn("Initial airport directory load deferred:", err);
    });
  });
}
startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
