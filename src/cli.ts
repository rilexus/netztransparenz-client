import { downloadPaymentFile, listPaymentFiles } from "./files.js";
import { MarketValueClient } from "./marketValues.js";
import { readPayments } from "./payments.js";
import { summarizePlants } from "./plants.js";

const USAGE = `Usage:
  files                          lists the payment files
  plants KEY [KEY …]             shows the support status and output of plants, by plant key or EEG number
  market-values YYYY-MM YYYY-MM  shows monthly market values
  market-values                  shows annual market values`;

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

async function showPlants(keys: string[]): Promise<void> {
  const files = await listPaymentFiles();
  const results = await Promise.all(
    files.map(async (file) => {
      const path = await downloadPaymentFile(file, "downloads");
      const plants = await summarizePlants(readPayments(path, { plants: keys }));
      return [...plants.values()].map((plant) => ({
        ...plant,
        year: file.year,
        operator: file.operator,
      }));
    }),
  );
  print(results.flat());
}

async function showMarketValues(range: string[]): Promise<void> {
  const { CLIENT_ID: clientId, CLIENT_SECRET: clientSecret } = process.env;
  if (!clientId || !clientSecret) throw new Error("Set CLIENT_ID and CLIENT_SECRET in .env.");
  const client = new MarketValueClient({ clientId, clientSecret });
  const [from, to] = range;
  print(from && to ? await client.getMonthly(from, to) : await client.getAnnual());
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "files" && args.length === 0) print(await listPaymentFiles());
  else if (command === "plants" && args.length > 0) await showPlants(args);
  else if (command === "market-values" && args.length % 2 === 0 && args.length <= 2) {
    await showMarketValues(args);
  } else throw new Error(USAGE);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
