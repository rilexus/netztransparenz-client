# netztransparenz-client

A TypeScript client for EEG payments per plant and for market values. See [README.md](README.md) for its features and limitations.

## Commands

| Task                                                                | Command                              |
| ------------------------------------------------------------------- | ------------------------------------ |
| Install                                                             | `pnpm install`                       |
| Check a change                                                      | `pnpm check`                         |
| Test against the real website and API, only after changes in `src/` | `pnpm test:live`                     |
| Release a version, only when the user asks                          | `pnpm release <patch\|minor\|major>` |

## Rules

- **Never print, log, or commit the values in `.env`.** Error messages must not contain the secret.
- **Send at most one request per second to the API.** It blocks IP addresses for two hours.
- **Use invented plants in tests.** Rows for small plants can point to private individuals.
- **Don't guess unknown formats.** The reader stops at rows and headers that it doesn't know, so that wrong data doesn't go unnoticed.

## Traps in the data

- The Web API has no data about single plants. `anspruchverguetungeeg` is about negative power prices.
- The English download page can link the file of an earlier year, so the client reads the German page.
- The operators spell column names differently, and Amprion's files contain Latin-1.
- In a category, `kVG` means no entitlement to payment, and `K33b3--SO-DV` is direct marketing without support.
