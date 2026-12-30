import { expect, test } from "vitest";
import { listPaymentFiles, MarketValueClient, OPERATORS } from "../src/index.js";

test("the download page lists a file from each operator for the same year", async () => {
  const files = await listPaymentFiles();
  expect(files.map((file) => file.operator).sort()).toEqual([...OPERATORS]);
  expect(new Set(files.map((file) => file.year)).size).toBe(1);
});

const { CLIENT_ID: clientId = "", CLIENT_SECRET: clientSecret = "" } = process.env;
test.skipIf(!clientId)("the API returns market values", async () => {
  const client = new MarketValueClient({ clientId, clientSecret });
  const [january] = await client.getMonthly("2025-01", "2025-01");
  expect(january).toEqual({
    month: "2025-01",
    windOnshore: 8.506,
    windOffshore: 9.702,
    solar: 11.511,
  });
  const annual = await client.getAnnual();
  expect(annual.find(({ year }) => year === 2025)?.windOnshore).toBe(7.441);
});
