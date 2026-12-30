import { setTimeout as sleep } from "node:timers/promises";
import { parseNumber } from "./csv.js";
import { NetztransparenzError } from "./errors.js";

const TOKEN_URL = "https://identity.netztransparenz.de/users/connect/token";
const API_URL = "https://ds.netztransparenz.de/api/v1/data";

/** Average market values in ct/kWh. Null if the value isn't published. */
export interface MarketValues {
  windOnshore: number | null;
  windOffshore: number | null;
  solar: number | null;
}
export interface MonthlyMarketValues extends MarketValues {
  /** As `YYYY-MM`. */
  month: string;
}
export interface AnnualMarketValues extends MarketValues {
  year: number;
}

export interface MarketValueClientOptions {
  clientId: string;
  clientSecret: string;
  /** Minimum time between requests, in milliseconds. Defaults to 1000. */
  minIntervalMs?: number;
  /** Replaces the global `fetch`, for example in tests. */
  fetch?: typeof fetch;
}

/**
 * Client for the market values in the netztransparenz.de Web API.
 *
 * The API blocks an IP address for two hours if it repeatedly sends more than two requests per
 * second, so each client sends one request at a time. Share one instance across your app.
 */
export class MarketValueClient {
  readonly #options: Required<MarketValueClientOptions>;
  #token: { value: string; expiresAt: number } | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #nextStart = 0;

  constructor(options: MarketValueClientOptions) {
    if (!options.clientId || !options.clientSecret) {
      throw new TypeError("Set clientId and clientSecret.");
    }
    this.#options = { minIntervalMs: 1000, fetch, ...options };
  }

  /** The values of each published month in a range. Both ends are `YYYY-MM` and inclusive. */
  async getMonthly(from: string, to: string): Promise<MonthlyMarketValues[]> {
    const range = [from, to].map((month) => {
      const match = /^(20\d\d)-(0[1-9]|1[0-2])$/.exec(month);
      if (!match) throw new TypeError(`"${month}" isn't a month in the format YYYY-MM.`);
      return `${Number(match[2])}/${match[1]}`;
    });
    return parseMonthly(await this.#get(`marktpraemie/${range.join("/")}`));
  }

  /** The values of each published year, since 2013. */
  async getAnnual(): Promise<AnnualMarketValues[]> {
    return parseAnnual(await this.#get("Jahresmarktpraemie"));
  }

  #get(path: string): Promise<string> {
    const result = this.#queue.then(async () => {
      const token = await this.#getToken();
      const response = await this.#send(`${API_URL}/${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.text();
    });
    this.#queue = result.catch(() => {});
    return result;
  }

  async #getToken(): Promise<string> {
    if (this.#token && this.#token.expiresAt > Date.now()) return this.#token.value;
    const { clientId, clientSecret } = this.#options;
    const response = await this.#send(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    const { access_token, expires_in } = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    // Renews a minute early, so that the token doesn't expire on the way.
    this.#token = { value: access_token, expiresAt: Date.now() + (expires_in - 60) * 1000 };
    return access_token;
  }

  async #send(url: string, init: RequestInit): Promise<Response> {
    await sleep(Math.max(0, this.#nextStart - Date.now()));
    this.#nextStart = Date.now() + this.#options.minIntervalMs;
    const response = await this.#options.fetch(url, init);
    if (response.ok) return response;
    const hint =
      url === TOKEN_URL && response.status === 400 ? " Check the client ID and the secret." : "";
    throw new NetztransparenzError(
      `${url} returned HTTP ${response.status}.${hint}`,
      response.status,
    );
  }
}

const readValue = (text: string | undefined) => (text?.trim() ? parseNumber(text) : null);

function readTable(csv: string): string[][] {
  return csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) => line.split(";").map((cell) => cell.trim()));
}

function indexOf(names: string[], name: string): number {
  const index = names.indexOf(name);
  if (index === -1) {
    throw new NetztransparenzError(`The API's response has no "${name}". It may have changed.`);
  }
  return index;
}

export function parseMonthly(csv: string): MonthlyMarketValues[] {
  const [header = [], ...rows] = readTable(csv);
  const month = indexOf(header, "Monat");
  const windOnshore = indexOf(header, "MW Wind Onshore in ct/kWh");
  const windOffshore = indexOf(header, "MW Wind Offshore in ct/kWh");
  const solar = indexOf(header, "MW Solar in ct/kWh");
  return rows.map((cells) => {
    const [number = "", year] = (cells[month] ?? "").split("/");
    return {
      month: `${year}-${number.padStart(2, "0")}`,
      windOnshore: readValue(cells[windOnshore]),
      windOffshore: readValue(cells[windOffshore]),
      solar: readValue(cells[solar]),
    };
  });
}

export function parseAnnual(csv: string): AnnualMarketValues[] {
  const [header = [], ...rows] = readTable(csv);
  const names = rows.map(([name = ""]) => name);
  const windOnshore = rows[indexOf(names, "JW Wind an Land")];
  const windOffshore = rows[indexOf(names, "JW Wind auf See")];
  const solar = rows[indexOf(names, "JW Solar")];
  return header.slice(1).map((year, index) => ({
    year: Number(year),
    windOnshore: readValue(windOnshore?.[index + 1]),
    windOffshore: readValue(windOffshore?.[index + 1]),
    solar: readValue(solar?.[index + 1]),
  }));
}
