import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { promisify } from "node:util";
import yauzl from "yauzl";
import { parseNumber } from "./csv.js";
import { NetztransparenzError } from "./errors.js";

/** How the power was sold (Veräußerungsform). */
export const SALE_TYPES = {
  1: "feedInTariff",
  2: "marketPremium",
  3: "tenantElectricity",
  4: "fallbackTariff",
  5: "other",
} as const;
export type SaleType = (typeof SALE_TYPES)[keyof typeof SALE_TYPES];

/** One row of a payment file. A plant has several, for example one per month and category. */
export interface Payment {
  /** The plant key (EEG-Anlagenschlüssel), such as `E2132201…`. */
  plantKey: string;
  /** The MaStR number of the EEG plant, such as `EEG912645023842`. Some rows have a unit's `SEE…`. */
  registerNumber: string;
  /** The MaStR number of the grid operator. */
  gridOperator: string;
  saleType: SaleType;
  /** The payment category (Vergütungskategorie), such as `WiK101------05`. */
  category: string;
  kWh: number;
  /** What the plant received, in euros. Negative for corrections. */
  payment: number;
  /** What the grid operator received, such as penalties, in euros. */
  income: number;
  /** 1 to 12, or null for a value for the whole year. */
  month: number | null;
}

export interface ReadOptions {
  /** Returns only plants with one of these plant keys or register numbers. */
  plants?: Iterable<string>;
}

const COLUMNS = {
  registerNumber: "eeg_mastr_nr",
  plantKey: "eeg_anlagenschluessel",
  gridOperator: "nb_mastr_nr",
  saleType: "veraeusserungsform",
  category: "verguetungskategorie",
  kWh: "strommenge",
  payment: "eeg_zahlung",
  income: "eeg_einnahmen",
  month: "monat",
};
type Columns = Record<keyof typeof COLUMNS, number>;

const openZip = promisify<string, yauzl.Options, yauzl.ZipFile>(yauzl.open);

/**
 * Reads the rows of a payment file without loading it into memory. A file has millions of rows, so
 * pass `plants` if you don't need all of them.
 */
export async function* readPayments(
  path: string,
  options: ReadOptions = {},
): AsyncGenerator<Payment> {
  const plants = options.plants && new Set(options.plants);
  let tables = 0;
  for await (const { name, stream } of csvFiles(path)) {
    tables++;
    let columns: Columns | undefined;
    // Latin-1 keeps every byte, so `decode` can still find out the real encoding of a line.
    for await (const line of createInterface({ input: stream.setEncoding("latin1") })) {
      const cells = line.split(";");
      if (!columns) {
        columns = readHeader(cells, name);
        continue;
      }
      if (line === "") continue;
      const cell = (column: keyof Columns) => decode(cells[columns?.[column] ?? -1] ?? "").trim();
      const plantKey = cell("plantKey");
      const registerNumber = cell("registerNumber");
      if (plants && !plants.has(plantKey) && !plants.has(registerNumber)) continue;

      const saleType = SALE_TYPES[cell("saleType") as unknown as keyof typeof SALE_TYPES];
      const month = Number(cell("month") || Number.NaN);
      if (!saleType || !(month >= 0 && month <= 12)) {
        throw new NetztransparenzError(`${name} has a row in an unknown format: ${line}`);
      }
      yield {
        plantKey,
        registerNumber,
        gridOperator: cell("gridOperator"),
        saleType,
        category: cell("category"),
        kWh: parseNumber(cell("kWh")),
        payment: parseNumber(cell("payment")),
        income: parseNumber(cell("income")),
        month: month || null,
      };
    }
  }
  if (tables === 0) throw new NetztransparenzError(`${path} contains no CSV file.`);
}

/** The operators spell some column names differently, such as `EEG-Anlagenschluessel`. */
function readHeader(cells: string[], name: string): Columns {
  const names = cells.map((cell) =>
    decode(cell)
      .replace(/^\uFEFF|\(.*\)/g, "")
      .trim()
      .toLowerCase()
      .replaceAll("-", "_"),
  );
  const columns = Object.entries(COLUMNS).map(([key, column]) => [key, names.indexOf(column)]);
  const missing = columns.filter(([, index]) => index === -1).map(([key]) => key);
  if (missing.length > 0) {
    throw new NetztransparenzError(`${name} lacks these columns: ${missing.join(", ")}`);
  }
  return Object.fromEntries(columns);
}

/** Amprion mixes in Latin-1. The other files are UTF-8. */
function decode(latin1: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Tests for bytes outside ASCII.
  if (/^[\x00-\x7F]*$/.test(latin1)) return latin1;
  const utf8 = Buffer.from(latin1, "latin1").toString("utf8");
  return utf8.includes("\uFFFD") ? latin1 : utf8;
}

async function* csvFiles(path: string): AsyncGenerator<{ name: string; stream: Readable }> {
  const zip = await openZip(path, { lazyEntries: true, autoClose: false });
  const openStream = promisify<yauzl.Entry, Readable>(zip.openReadStream.bind(zip));
  try {
    const entries = await new Promise<yauzl.Entry[]>((resolve, reject) => {
      const found: yauzl.Entry[] = [];
      zip.on("entry", (entry: yauzl.Entry) => {
        found.push(entry);
        zip.readEntry();
      });
      zip.on("end", () => resolve(found));
      zip.on("error", reject);
      zip.readEntry();
    });
    for (const entry of entries) {
      if (/\.csv$/i.test(entry.fileName)) {
        yield { name: entry.fileName, stream: await openStream(entry) };
      }
    }
  } finally {
    zip.close();
  }
}
