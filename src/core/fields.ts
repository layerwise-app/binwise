import { z } from 'zod';
import { MAX_QTY } from './qty';
import { binCodePattern } from './import';

export const id = z.string().min(1).max(40);
export const qty = z.number().int().min(0).max(MAX_QTY, 'That quantity is too large.');
export const positiveQty = z.number().int().min(1, 'Use a number above zero.').max(MAX_QTY, 'That quantity is too large.');
export const cost = z.number().int().min(0).max(100_000_000, 'That cost is too large.');
export const requestId = z.string().min(8).max(64);
export const line = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is empty.`).max(max, `${label} is longer than ${max} characters.`);
export const optionalLine = (label: string, max: number) =>
  z.string().trim().max(max, `${label} is longer than ${max} characters.`);
export const binCode = z.string().trim().toUpperCase().regex(binCodePattern, 'A bin code is 1 to 12 letters, digits, dots or dashes.');
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a full email address.'));
