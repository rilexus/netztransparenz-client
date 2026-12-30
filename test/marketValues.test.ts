import { expect, test, vi } from "vitest";
import { MarketValueClient } from "../src/index.js";

const MONTHLY = `Monat;MW-EPEX in ct/kWh;MW Wind Onshore in ct/kWh;MW Wind Offshore in ct/kWh;MW Solar in ct/kWh
1/2025;11,414;8,506;9,702;11,511
2/2025;12,852;;11,741;`;
const ANNUAL = `Alle Werte in ct/kWh;2024;2025
JW;7,946;8,932
JW Wind an Land;6,293;7,441
JW Wind auf See;6,777;8,059
JW Solar;4,624;4,508`;

function setUp(expiresIn = 3600) {
  const fetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    if (String(url).endsWith("/token")) {
      return Response.json({ access_token: "token-1", expires_in: expiresIn });
    }
    return new Response(String(url).includes("Jahres") ? ANNUAL : MONTHLY);
  });
  const options = { clientId: "id", clientSecret: "s3cret", minIntervalMs: 0, fetch };
  return { fetch, client: new MarketValueClient(options) };
}

test("reads monthly and annual values, and reuses the token", async () => {
  const { client, fetch } = setUp();
  const [monthly, annual] = await Promise.all([
    client.getMonthly("2025-01", "2025-02"),
    client.getAnnual(),
  ]);
  expect(monthly).toEqual([
    { month: "2025-01", windOnshore: 8.506, windOffshore: 9.702, solar: 11.511 },
    { month: "2025-02", windOnshore: null, windOffshore: 11.741, solar: null },
  ]);
  expect(annual[1]).toEqual({ year: 2025, windOnshore: 7.441, windOffshore: 8.059, solar: 4.508 });
  expect(fetch.mock.calls.map(([url]) => String(url).split("/").slice(3).join("/"))).toEqual([
    "users/connect/token",
    "api/v1/data/marktpraemie/1/2025/2/2025",
    "api/v1/data/Jahresmarktpraemie",
  ]);
  expect(fetch.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: "Bearer token-1" });
});

test("gets a new token when the old one is about to expire", async () => {
  const { client, fetch } = setUp(30);
  await client.getAnnual();
  await client.getAnnual();
  expect(fetch.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(2);
});

test("explains wrong credentials without showing the secret", async () => {
  const fetch = async () => Response.json({ error: "invalid_client" }, { status: 400 });
  const client = new MarketValueClient({ clientId: "id", clientSecret: "s3cret", fetch });
  const error = await client.getAnnual().catch((e: unknown) => e as Error);
  expect(error).toMatchObject({
    status: 400,
    message: expect.stringContaining("Check the client ID"),
  });
  expect(String(error)).not.toContain("s3cret");
});

test("rejects months in the wrong format before it sends a request", async () => {
  const { client, fetch } = setUp();
  await expect(client.getMonthly("1/2025", "2025-02")).rejects.toThrow(TypeError);
  expect(fetch).not.toHaveBeenCalled();
});
