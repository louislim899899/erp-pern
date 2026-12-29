import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

export function input<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException({
    message: result.error.issues.map(issue => [issue.path.join('.'), issue.message].filter(Boolean).join(' · ')),
  });
  return result.data;
}

export const id = z.string().uuid();
export const optionalId = id.nullish();
export const label = z.string().trim().min(1).max(200);
export const notes = z.string().trim().max(10000).nullish();
export const decimal = z.string().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter a nonnegative decimal using at most six decimal places.');
export const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount with at most two decimal places.');
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
}, 'Enter a valid calendar date.');
export const atDay = (value?: string | null) => value ? new Date(value + 'T00:00:00Z') : null;
export const list = z.object({
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(500000).default(1),
  size: z.coerce.number().int().min(1).max(100).default(12),
  archived: z.enum(['true', 'false']).default('false'),
});
export const contains = (value: string) => ({ contains: value, mode: 'insensitive' } as const);
export const round = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
