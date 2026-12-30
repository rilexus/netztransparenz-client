import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { NetztransparenzError } from "./errors.js";

// The German page. In December 2026, the English one still linked Amprion's file of the year before.
const PAGE =
  "https://www.netztransparenz.de/de-de/Erneuerbare-Energien-und-Umlagen/EEG/EEG-Abrechnungen/EEG-Jahresabrechnungen/EEG-Bewegungsdaten";

/** The transmission system operators. */
export const OPERATORS = ["50hertz", "amprion", "tennet", "transnetbw"] as const;
export type Operator = (typeof OPERATORS)[number];

/** A ZIP file with the payments that one transmission system operator reports for one year. */
export interface PaymentFile {
  operator: Operator;
  /** The year of the feed-in. */
  year: number;
  url: string;
}

export interface FetchOptions {
  /** Replaces the global `fetch`, for example in tests. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/** Lists the files that the download page offers, which are usually those of the latest year. */
export async function listPaymentFiles(options: FetchOptions = {}): Promise<PaymentFile[]> {
  const response = await request(PAGE, options);
  const files = parsePaymentFiles(await response.text());
  if (files.length === 0) {
    throw new NetztransparenzError(
      "The download page lists no payment files. It may have changed.",
    );
  }
  return files;
}

export function parsePaymentFiles(html: string): PaymentFile[] {
  const files = new Map<string, PaymentFile>();
  for (const [, href = ""] of html.matchAll(/href="([^"]+\.zip)[^"]*"/gi)) {
    const url = new URL(href.replaceAll("&amp;", "&"), PAGE).href;
    const name = decodeURIComponent(url.split("/").at(-1) ?? "").toLowerCase();
    const operator = OPERATORS.find((known) => name.includes(known));
    const year = /\b(20\d\d)\b/.exec(name.replaceAll("_", " "))?.[1];
    if (operator && year && name.includes("bewegungsdaten")) {
      files.set(url, { operator, year: Number(year), url });
    }
  }
  return [...files.values()];
}

/** Downloads a file into a folder and returns its path. Keeps a file that's already there. */
export async function downloadPaymentFile(
  file: PaymentFile,
  directory: string,
  options: FetchOptions = {},
): Promise<string> {
  const path = join(directory, `eeg-payments-${file.year}-${file.operator}.zip`);
  if (existsSync(path)) return path;
  mkdirSync(directory, { recursive: true });
  const response = await request(file.url, options);
  if (!response.body) throw new NetztransparenzError(`${file.url} is empty.`);
  const partial = `${path}.tmp`;
  try {
    await pipeline(
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
      createWriteStream(partial),
    );
    renameSync(partial, path);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
  return path;
}

async function request(url: string, options: FetchOptions): Promise<Response> {
  const { fetch: send = fetch, signal } = options;
  const response = await send(url, signal ? { signal } : {});
  if (!response.ok) {
    throw new NetztransparenzError(`${url} returned HTTP ${response.status}.`, response.status);
  }
  return response;
}
