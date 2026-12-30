import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { parseNumber } from "../src/csv.js";
import { type Payment, readPayments, summarizePlants } from "../src/index.js";
import { zip } from "./zip.js";

const HEADER =
  "EEG_Mastr_Nr;EEG_Anlagenschluessel;NB_Mastr_Nr;UENB_Mastr_Nr;Veraeusserungsform;Verguetungskategorie;Strommenge;EEG_Zahlung;EEG_Einnahmen;Monat";
const row = (plant: string, sale: number, category: string, rest: string) =>
  `EEG${plant};E${plant};SNB1;SNB2;${sale};${category};${rest}`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "payments-"));
});
afterEach(() => rmSync(dir, { recursive: true }));

function save(files: Record<string, string | Buffer>): string {
  const path = join(dir, "test.zip");
  writeFileSync(path, zip(files));
  return path;
}

async function read(path: string, plants?: string[]): Promise<Payment[]> {
  const rows: Payment[] = [];
  for await (const payment of readPayments(path, plants ? { plants } : {})) rows.push(payment);
  return rows;
}

test("reads rows from all files, whatever the spelling of the header", async () => {
  const path = save({
    "folder/part1.csv": `\uFEFF${HEADER}\r\n${row("A", 2, "WiK101------05", "1.252,105;-818,55;0;2")}\r\n`,
    "folder/part2.csv": `${HEADER.replace("EEG_Anl", "EEG-Anl").replace("form;", "form (Code);")};;\n${row("B", 5, "WiK33b3--SO-DV", "7;0;1,5;0;;")}`,
    "readme.txt": "ignored",
  });
  expect(await read(path)).toEqual([
    {
      plantKey: "EA",
      registerNumber: "EEGA",
      gridOperator: "SNB1",
      saleType: "marketPremium",
      category: "WiK101------05",
      kWh: 1252.105,
      payment: -818.55,
      income: 0,
      month: 2,
    },
    {
      plantKey: "EB",
      registerNumber: "EEGB",
      gridOperator: "SNB1",
      saleType: "other",
      category: "WiK33b3--SO-DV",
      kWh: 7,
      payment: 0,
      income: 1.5,
      month: null,
    },
  ]);
  expect((await read(path, ["EB"])).map((p) => p.plantKey)).toEqual(["EB"]);
  expect((await read(path, ["EEGA"])).map((p) => p.plantKey)).toEqual(["EA"]);
});

test("reads UTF-8 and Latin-1", async () => {
  const content = `${HEADER}\n${row("Süd", 1, "SoK", "1;1;0;0")}`;
  const path = save({ "a.csv": content, "b.csv": Buffer.from(content, "latin1") });
  expect((await read(path, ["ESüd"])).map((p) => p.plantKey)).toEqual(["ESüd", "ESüd"]);
});

test("rejects files in an unknown format", async () => {
  await expect(read(save({ "a.csv": "EEG_Mastr_Nr;Monat\n" }))).rejects.toThrow(/lacks .*plantKey/);
  await expect(
    read(save({ "a.csv": `${HEADER}\n${row("A", 9, "x", "1;1;0;0")}` })),
  ).rejects.toThrow(/unknown format/);
  await expect(read(save({ "a.txt": "" }))).rejects.toThrow(/no CSV/);
});

test("parses German numbers and rejects others", () => {
  expect(["1.234.567,8", "-0,5", "12", ",5", ""].map(parseNumber)).toEqual([
    1234567.8, -0.5, 12, 0.5, 0,
  ]);
  for (const text of ["1.5", "1e5", "-", "abc"]) expect(() => parseNumber(text)).toThrow();
});

test("decides support by the kind of sale, not by the amount", async () => {
  const payment = (plantKey: string, values: Partial<Payment>): Payment => ({
    plantKey,
    registerNumber: "",
    gridOperator: "",
    saleType: "other",
    category: "",
    kWh: 0,
    payment: 0,
    income: 0,
    month: null,
    ...values,
  });
  const plants = await summarizePlants([
    // The premium is zero, but the plant is still supported.
    payment("high-prices", { saleType: "marketPremium", category: "WiK101------05", kWh: 0.1 }),
    payment("high-prices", { saleType: "marketPremium", category: "WiK101------05", kWh: 0.2 }),
    // A refund and an empty premium row don't mean support.
    payment("expired", { category: "WiK33b3--SO-DV", kWh: 100 }),
    payment("expired", { category: "WiK62-------FB", payment: 50 }),
    payment("expired", { saleType: "marketPremium", category: "WiK-kVG-MPM--0" }),
  ]);
  expect(plants.get("high-prices")).toMatchObject({ supported: true, kWh: 0.3, payment: 0 });
  expect(plants.get("expired")).toMatchObject({
    supported: false,
    kWh: 100,
    payment: 50,
    saleTypes: ["other", "marketPremium"],
  });
});
