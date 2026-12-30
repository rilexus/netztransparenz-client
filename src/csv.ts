import { NetztransparenzError } from "./errors.js";

/** Reads a German number such as `-1.234,5`. */
export function parseNumber(text: string): number {
  const value = text.trim();
  if (value === "") return 0;
  if (!/^-?(\d+|\d{1,3}(\.\d{3})+)?(,\d+)?$/.test(value) || value === "-") {
    throw new NetztransparenzError(`"${value}" isn't a number in the known format.`);
  }
  return Number(value.replaceAll(".", "").replace(",", "."));
}
