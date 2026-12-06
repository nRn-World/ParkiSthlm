// Ren taxe- och avgiftsberäkning för Stockholms fem taxeområden.
import { getCurrentPrice, type TariffId } from "./data";

export type TariffFeeSegment = { start: Date; end: Date; amount: number };
export type TariffFeeCalculation = { total: number; segments: TariffFeeSegment[]; capped: boolean };

export const MAX_FEE_CALCULATION_DAYS = 31;

export function isTariffId(value: unknown): value is TariffId {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function calculateTariffFee(tariff: TariffId, start: Date, end: Date): TariffFeeCalculation | null {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end.getTime() <= start.getTime()) {
    return null;
  }
  const maxMs = MAX_FEE_CALCULATION_DAYS * 24 * 60 * 60 * 1000;
  const capped = end.getTime() - start.getTime() > maxMs;
  const cappedEnd = new Date(capped ? start.getTime() + maxMs : end.getTime());
  const stepMs = 5 * 60 * 1000;
  const segments: TariffFeeSegment[] = [];
  let total = 0;
  let cursor = new Date(start.getTime());

  while (cursor.getTime() < cappedEnd.getTime()) {
    const next = new Date(Math.min(cursor.getTime() + stepMs, cappedEnd.getTime()));
    const amount = getCurrentPrice(tariff, cursor).amount;
    total += (amount * (next.getTime() - cursor.getTime())) / (60 * 60 * 1000);
    const last = segments[segments.length - 1];
    if (last && last.amount === amount && last.end.getTime() === cursor.getTime()) {
      last.end = next;
    } else {
      segments.push({ start: new Date(cursor.getTime()), end: next, amount });
    }
    cursor = next;
  }

  return { total, segments, capped };
}

/** Nästa gång priset för en taxa ändras (söker 72 timmar framåt). */
export function nextPriceChange(tariff: TariffId, from: Date): { at: Date; amount: number } | null {
  if (tariff === 1) return null;
  const stepMs = 5 * 60 * 1000;
  const startAmount = getCurrentPrice(tariff, from).amount;
  const end = from.getTime() + 72 * 60 * 60 * 1000;
  for (let time = Math.floor(from.getTime() / stepMs) * stepMs + stepMs; time <= end; time += stepMs) {
    const moment = new Date(time);
    const amount = getCurrentPrice(tariff, moment).amount;
    if (amount !== startAmount) return { at: moment, amount };
  }
  return null;
}

/** Nästa gång avgiftsläget skiftar mellan gratis (0 kr) och avgift (söker 8 dygn framåt). */
export function nextFreeBoundary(
  tariff: TariffId,
  from: Date,
): { at: Date; amount: number; freeBefore: boolean } | null {
  const stepMs = 5 * 60 * 1000;
  const end = from.getTime() + 8 * 24 * 60 * 60 * 1000;
  let previous = getCurrentPrice(tariff, from).amount;
  for (let time = Math.floor(from.getTime() / stepMs) * stepMs + stepMs; time <= end; time += stepMs) {
    const moment = new Date(time);
    const amount = getCurrentPrice(tariff, moment).amount;
    if (amount === previous) continue;
    if (amount === 0 || previous === 0) return { at: moment, amount, freeBefore: previous === 0 };
    previous = amount;
  }
  return null;
}
