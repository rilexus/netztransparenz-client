# netztransparenz-client

A TypeScript client for two kinds of data from [netztransparenz.de](https://www.netztransparenz.de), the website of the four German transmission system operators:

- **EEG payments per plant:** whether a plant still gets support under the German Renewable Energy Sources Act (EEG), and how much power it fed in. This data comes from ZIP files and needs no account.
- **Market values:** the average value of wind and solar power per month and year. This data comes from the Web API and needs an account.

## Install

The package installs from GitHub and builds itself during the installation. It needs Node.js 22.12 or later.

With pnpm, first allow the package to run its build in your project's `package.json`:

```json
{
  "pnpm": {
    "onlyBuiltDependencies": ["netztransparenz-client"]
  }
}
```

Then install it:

```sh
pnpm add github:rilexus/netztransparenz-client#v0.1.1
```

## EEG payments

```ts
import {
  downloadPaymentFile,
  listPaymentFiles,
  readPayments,
  summarizePlants,
} from "netztransparenz-client";

const plants = ["EEG912645023842"]; // MaStR numbers of EEG plants, or plant keys

for (const file of await listPaymentFiles()) {
  const path = await downloadPaymentFile(file, "downloads");
  const summary = await summarizePlants(readPayments(path, { plants }));
  for (const { plantKey, supported, kWh } of summary.values()) {
    console.log(file.year, file.operator, plantKey, supported, kWh);
  }
}
```

`summarizePlants` returns the following for each plant key:

| Field       | Value                                                                             |
| ----------- | --------------------------------------------------------------------------------- |
| `supported` | Whether the plant sold power with EEG support during at least a part of the year  |
| `kWh`       | The power that the plant fed in, with or without support                          |
| `payment`   | What the plant received, in euros, including refunds that don't depend on support |
| `saleTypes` | How the power was sold, such as `marketPremium`                                   |

To get the single rows, use `readPayments` alone.

### Behavior to know about

- **Use `supported`, not `payment`, to find out if support has ended.** The market premium is zero while power prices are high, and plants without support can still get small refunds.
- **`false` doesn't prove that the entitlement has ended.** Operators can also choose to sell directly without support for a while. Compare the value with the commissioning year.
- **A missing plant hasn't necessarily left support.** Plants without support usually stay in the files. Look in the files of all four operators, and search by plant key and by register number.
- **`supported` covers the whole year.** For a plant whose support ended on 31 December 2025, the value for 2025 is `true`.
- **Several turbines can share a plant key.** The payments and kWh then belong to all of them together.
- **The website offers only the latest year,** and publishes it in the second half of the following year. Keep the files if you need earlier years.
- **The files are large.** They have about 180 MB in total, and millions of rows. `readPayments` doesn't load them into memory.

## Market values

Register in the [Web API portal](https://api-portal.netztransparenz.de), and create a client there to get an ID and a secret.

```ts
import { MarketValueClient } from "netztransparenz-client";

const client = new MarketValueClient({ clientId, clientSecret });
const months = await client.getMonthly("2025-01", "2025-12");
const years = await client.getAnnual();

console.log(months[0]?.windOnshore); // ct/kWh, or null if it isn't published
```

The API blocks an IP address for two hours if it repeatedly sends more than two requests per second. Each client sends one request per second, so share one instance across your app.

## Command line

To use market values, copy `.env.example` to `.env`, and add your client ID and secret. Git ignores `.env`.

| Command                                           | Description                                                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm --silent cli files`                         | Lists the payment files                                                                                 |
| `pnpm --silent cli plants KEY`                    | Downloads all files to `downloads/` if needed, and shows the plants with these keys or register numbers |
| `pnpm --silent cli market-values 2025-01 2025-12` | Shows monthly market values                                                                             |
| `pnpm --silent cli market-values`                 | Shows annual market values                                                                              |

## Development

```sh
pnpm install
pnpm check       # lint, type check, and offline tests
pnpm test:live   # sends a few requests to the website and the API
```

## Release a new version

Versions follow [semantic versioning](https://semver.org). Choose the part of the version to increase by what changed for people who use the package:

| Part    | Use it for                                                                                 |
| ------- | ------------------------------------------------------------------------------------------ |
| `patch` | Fixes that don't change the input or the output, such as after the website changes.        |
| `minor` | New methods, options, or output fields. Before version 1.0.0, also breaking changes.       |
| `major` | Breaking changes, such as a renamed or removed field. From 0.x, it releases version 1.0.0. |

Commit your changes on `main`, then run the command with that part:

```sh
pnpm release patch # Or minor, or major.
```

The command stops if you have uncommitted changes, if `origin/main` has commits that you don't have, or if `pnpm check` fails. Otherwise, it updates the version in `package.json` and in the install instructions of this README, commits the changes, adds a tag such as `v0.1.1`, and pushes the commit and the tag to GitHub.

The command doesn't run the tests against the real website and API. After changes in `src/`, run `pnpm test:live` first.

Projects that pin a version keep it until you change the tag in their `package.json`.

## License

[MIT](LICENSE). The license covers this code, not the data from netztransparenz.de.
