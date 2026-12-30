import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { downloadPaymentFile, listPaymentFiles } from "../src/index.js";

const PAGE = `
  <a href="/cdn/files/1/tennet%20tso%20gmbh%20eeg-zahlungen%20bewegungsdaten%202025.zip?a=1&amp;b=2">TenneT</a>
  <a href="https://example.org/2024/amprion%20eeg-zahlungen%20bewegungsdaten%202025.zip">Amprion</a>
  <a href="/cdn/files/3/tennet_stammdaten_2025.zip">Other data</a>
  <a href="/cdn/files/4/bewegungsdaten_legende.xlsx">Legend</a>`;

test("lists payment files with the year from the file name", async () => {
  const fetch = vi.fn(async () => new Response(PAGE));
  expect(await listPaymentFiles({ fetch })).toEqual([
    {
      operator: "tennet",
      year: 2025,
      url: "https://www.netztransparenz.de/cdn/files/1/tennet%20tso%20gmbh%20eeg-zahlungen%20bewegungsdaten%202025.zip",
    },
    {
      operator: "amprion",
      year: 2025,
      url: "https://example.org/2024/amprion%20eeg-zahlungen%20bewegungsdaten%202025.zip",
    },
  ]);
  await expect(listPaymentFiles({ fetch: async () => new Response("") })).rejects.toThrow(
    /changed/,
  );
});

test("downloads a file once, and leaves nothing behind after an error", async () => {
  const dir = mkdtempSync(join(tmpdir(), "files-"));
  const file = { operator: "tennet", year: 2025, url: "https://example.org/a.zip" } as const;
  try {
    const broken = new ReadableStream({ start: (c) => c.error(new Error("connection lost")) });
    await expect(
      downloadPaymentFile(file, dir, { fetch: async () => new Response(broken) }),
    ).rejects.toThrow("connection lost");
    await expect(
      downloadPaymentFile(file, dir, { fetch: async () => new Response("", { status: 404 }) }),
    ).rejects.toMatchObject({ status: 404 });
    expect(readdirSync(dir)).toEqual([]);

    const fetch = vi.fn(async () => new Response("data"));
    const path = await downloadPaymentFile(file, dir, { fetch });
    expect(await downloadPaymentFile(file, dir, { fetch })).toBe(path);
    expect(readFileSync(path, "utf8")).toBe("data");
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
