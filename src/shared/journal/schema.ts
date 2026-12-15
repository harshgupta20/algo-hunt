/** zod schemas for the journal's payloads. */
import { z } from 'zod';
import type { JrOrderInput, JrSettings } from './types';

const name = z.string().trim().min(1, 'A name is needed').max(80);
const aliases = z.array(z.string().trim().max(80)).max(50).default([]);
const price = z.number().positive().max(1e9);

export const JR_LIMITS = { accounts: 50, items: 300, fields: 20, options: 100, sources: 10, tags: 20, stockNames: 3000 } as const;

function unique<T extends { name: string }>(what: string) {
  return (list: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    list.forEach((x, i) => {
      const k = x.name.trim().toLowerCase();
      if (seen.has(k)) ctx.addIssue({ code: 'custom', path: [i, 'name'], message: `Two ${what} are called “${x.name}”` });
      seen.add(k);
    });
  };
}

const item = z.object({ id: z.string().min(1).max(64), name, aliases, archived: z.boolean().default(false) });
const rupees = z.number().min(0).max(1e6);
const brokerage = z.object({ pct: z.number().min(0).max(5), max: rupees.nullable(), min: rupees.nullable() });
const accountCharges = z.object({ delivery: brokerage, intraday: brokerage, dp: rupees, cdsl: rupees, buybackDp: rupees });
/** A deposit (+) or withdrawal (−) of an account's funds. */
const fund = z.object({
  id: z.string().min(1).max(64),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().min(-1e12).max(1e12).refine((v) => v !== 0, 'Amount can’t be 0'),
  note: z.string().trim().max(120).nullable().default(null),
});

export const jrSettingsSchema: z.ZodType<JrSettings> = z.object({
  accounts: z
    .array(item.extend({ broker: z.string().trim().max(60).nullable().default(null), capital: z.number().min(0).max(1e12).nullable().default(null), charges: accountCharges.nullable().optional(), funds: z.array(fund).max(2000).optional() }))
    .max(JR_LIMITS.accounts)
    .superRefine(unique('accounts')),
  strategies: z.array(item).max(JR_LIMITS.items).superRefine(unique('strategies')),
  tags: z.array(item).max(JR_LIMITS.items).superRefine(unique('setups')),
  fields: z
    .array(z.object({ id: z.string().min(1).max(64), name, options: z.array(z.string().trim().min(1).max(80)).max(JR_LIMITS.options), aliases }))
    .max(JR_LIMITS.fields)
    .superRefine(unique('dropdowns')),
  sources: z
    .array(z.object({ id: z.string().min(1).max(64), name, url: z.string().trim().url('Paste the Google Sheet link').max(2000), enabled: z.boolean() }))
    .max(JR_LIMITS.sources),
  dateOrder: z.enum(['DMY', 'MDY']),
  stockNames: z
    .array(z.object({ text: z.string().trim().min(1, 'Write the name').max(80), symbol: z.string().trim().min(1, 'Pick the stock').max(40).transform((s) => s.toUpperCase()) }))
    .max(JR_LIMITS.stockNames)
    .default([]),
}) as z.ZodType<JrSettings>;

export const jrOrderInputSchema: z.ZodType<JrOrderInput> = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date'),
    account: z.string().trim().max(80),
    action: z.enum(['BUY', 'SELL', 'MOVE']),
    symbol: z.string().trim().min(1, 'Pick the stock').max(40).transform((s) => s.toUpperCase()),
    qty: z.number().min(0).max(1e9),
    price: z.number().min(0).max(1e9),
    stopLoss: price.nullable(),
    target: price.nullable(),
    strategy: z.string().trim().max(80).nullable().transform((s) => s || null),
    tags: z.array(z.string().trim().min(1).max(80)).max(JR_LIMITS.tags),
    fields: z.record(z.string().max(80), z.string().trim().max(200)),
    comments: z.string().trim().max(4000).nullable().transform((s) => s || null),
    listed: z.boolean().optional(),
    counted: z.boolean().optional(),
    via: z.enum(['IPO', 'BUYBACK']).optional(),
  })
  .superRefine((o, ctx) => {
    if (o.via === 'IPO' && o.action !== 'BUY') ctx.addIssue({ code: 'custom', path: ['via'], message: 'An IPO allotment is a Buy' });
    if (o.via === 'BUYBACK' && o.action !== 'SELL') ctx.addIssue({ code: 'custom', path: ['via'], message: 'A buyback is a Sell' });
    if (o.action === 'MOVE') {
      if (o.stopLoss === null && o.target === null) ctx.addIssue({ code: 'custom', path: ['stopLoss'], message: 'Give the new stop-loss or target' });
    } else {
      if (!(o.qty > 0)) ctx.addIssue({ code: 'custom', path: ['qty'], message: 'Quantity must be above 0' });
      if (!(o.price > 0)) ctx.addIssue({ code: 'custom', path: ['price'], message: 'Price must be above 0' });
    }
  }) as z.ZodType<JrOrderInput>;

export const jrPreviewSchema = z.object({ url: z.string().trim().min(1).max(2000) });

/** Change the account and / or strategy of rows (one row, or every row of a trade). */
export const jrEditRowsSchema = z
  .object({
    ids: z.array(z.string().min(1).max(64)).min(1).max(5000),
    account: z.string().trim().max(80).optional(),
    strategy: z.string().trim().max(80).nullable().optional().transform((s) => (s === undefined ? undefined : s || null)),
    listed: z.boolean().optional(),
    counted: z.boolean().optional(),
  })
  .refine((x) => x.account !== undefined || x.strategy !== undefined || x.listed !== undefined || x.counted !== undefined, 'Give what to change');
