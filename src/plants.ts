import type { Payment, SaleType } from "./payments.js";

/** What the payment files say about one plant in one year. */
export interface PlantYear {
  plantKey: string;
  registerNumber: string;
  /**
   * Whether the plant sold power with EEG support during at least a part of the year. This doesn't
   * depend on the amount, because the market premium is zero while power prices are high. If it's
   * false, the operator might also have chosen to sell without support.
   */
  supported: boolean;
  /** The power that the plant fed in, with or without support. */
  kWh: number;
  /** What the plant received, in euros. Includes refunds that don't depend on support. */
  payment: number;
  saleTypes: SaleType[];
}

/** Whether a row is for power with EEG support. */
export function isSupported({ saleType, category }: Payment): boolean {
  // kVG: no entitlement (kein Vergütungsanspruch). K23b: market value after the end of support.
  return saleType !== "other" && !/kVG|K23b/.test(category);
}

/** Adds up the rows of each plant, by plant key. */
export async function summarizePlants(
  payments: AsyncIterable<Payment> | Iterable<Payment>,
): Promise<Map<string, PlantYear>> {
  const plants = new Map<string, PlantYear>();
  for await (const row of payments) {
    let plant = plants.get(row.plantKey);
    if (!plant) {
      const { plantKey, registerNumber } = row;
      plant = { plantKey, registerNumber, supported: false, kWh: 0, payment: 0, saleTypes: [] };
      plants.set(plantKey, plant);
    }
    plant.supported ||= isSupported(row);
    plant.kWh += row.kWh;
    plant.payment += row.payment;
    if (!plant.saleTypes.includes(row.saleType)) plant.saleTypes.push(row.saleType);
  }
  for (const plant of plants.values()) {
    plant.kWh = Math.round(plant.kWh * 1000) / 1000;
    plant.payment = Math.round(plant.payment * 100) / 100;
  }
  return plants;
}
