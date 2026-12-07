import type { EqExchangeFilter, EqPreset } from '@/shared/equity';
import { EQ_EXCHANGE_FILTERS, EQ_PRESETS, eqAlertInputSchema, eqBacktestRequestSchema, eqDefinitionSchema, eqExitRequestSchema, eqReturnsRequestSchema, eqScreenRequestSchema, eqWatchlistInputSchema } from '@/shared/equity';
import { EquityError } from '../../equity';
import type { AppContext } from '../context';
import { statusError, type Handler } from '../http';
import { parse } from '../schemas';

/** Service errors carry validation issues — return them alongside the message. */
function wrap(h: Handler): Handler {
  return async (req) => {
    try {
      return await h(req);
    } catch (err) {
      const e = statusError(err, 'EquityError');
      if (e) return Response.json({ error: e.message, issues: e.issues }, { status: e.status });
      throw err;
    }
  };
}

const PRESETS = new Set<string>(EQ_PRESETS.map((p) => p.value));
const EXCHANGES = new Set<string>(EQ_EXCHANGE_FILTERS.map((x) => x.value));
/** The ?exchange= of a stock list (NSE when absent or unknown). */
const exchangeOf = (v: string | null): EqExchangeFilter | undefined => (v && EXCHANGES.has(v) ? (v as EqExchangeFilter) : undefined);

/** Equity (NSE cash stocks): universe, strategies, watchlists, backtests, screens and returns. */
export function equityController(ctx: AppContext) {
  const svc = () => ctx.equity.service;
  const handlers = {
    stocks: (req) => {
      const preset = req.query.get('preset');
      if (preset && !PRESETS.has(preset)) return Response.json({ error: `preset must be one of ${[...PRESETS].join(', ')}` }, { status: 400 });
      const limit = Number(req.query.get('limit') ?? 200);
      const symbols = req.query.get('symbols');
      return svc().stocks({
        search: req.query.get('search') ?? undefined,
        preset: (preset as EqPreset | null) ?? undefined,
        symbols: symbols ? symbols.split(',').filter(Boolean) : undefined,
        limit: Number.isFinite(limit) && limit > 0 ? Math.min(limit, 10_000) : 200,
        exchange: exchangeOf(req.query.get('exchange')),
      });
    },
    presets: (req) => svc().presets(exchangeOf(req.query.get('exchange'))),
    templates: () => svc().templates(),

    listStrategies: () => svc().listStrategies(),
    getStrategy: (req) => svc().getStrategy(req.params.id!),
    createStrategy: async (req) => Response.json(await svc().createStrategy(parse(eqDefinitionSchema, req.body)), { status: 201 }),
    updateStrategy: (req) => svc().updateStrategy(req.params.id!, parse(eqDefinitionSchema, req.body)),
    duplicateStrategy: async (req) => Response.json(await svc().duplicateStrategy(req.params.id!), { status: 201 }),
    removeStrategy: async (req) => {
      await svc().removeStrategy(req.params.id!);
      return undefined;
    },
    validate: (req) => svc().validate(parse(eqDefinitionSchema, req.body)),

    listWatchlists: () => svc().listWatchlists(),
    createWatchlist: async (req) => Response.json(await svc().createWatchlist(parse(eqWatchlistInputSchema, req.body)), { status: 201 }),
    updateWatchlist: (req) => svc().updateWatchlist(req.params.id!, parse(eqWatchlistInputSchema, req.body)),
    removeWatchlist: async (req) => {
      await svc().removeWatchlist(req.params.id!);
      return undefined;
    },

    startBacktest: (req) => svc().startBacktest(parse(eqBacktestRequestSchema, req.body)),
    latestBacktest: async () => svc().latestBacktest(),
    backtestJob: async (req) => svc().backtestJob(req.params.id!),
    cancelBacktest: async (req) => svc().cancelBacktest(req.params.id!),
    startExitComparison: (req) => svc().startExitComparison(parse(eqExitRequestSchema, req.body)),
    latestExitComparison: async () => svc().latestExitComparison(),
    exitComparisonJob: async (req) => svc().exitComparisonJob(req.params.id!),
    cancelExitComparison: async (req) => svc().cancelExitComparison(req.params.id!),
    startRiseStudy: (req) => svc().startRiseStudy(parse(eqBacktestRequestSchema, req.body)),
    latestRiseStudy: async () => svc().latestRiseStudy(),
    riseStudyJob: async (req) => svc().riseStudyJob(req.params.id!),
    cancelRiseStudy: async (req) => svc().cancelRiseStudy(req.params.id!),
    candles: (req) => {
      const symbol = req.query.get('symbol') ?? '';
      const from = req.query.get('from') ?? '';
      const to = req.query.get('to') ?? '';
      if (!symbol || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new EquityError(400, 'symbol, from and to (yyyy-mm-dd) are required');
      return svc().candleRows(symbol.toUpperCase(), from, to);
    },
    backtestHistory: () => svc().backtestHistory(),
    backtestRecord: (req) => svc().backtestRecord(req.params.id!),
    removeBacktestRecord: async (req) => {
      await svc().removeBacktestRecord(req.params.id!);
      return undefined;
    },

    startScreen: (req) => svc().startScreen(parse(eqScreenRequestSchema, req.body)),
    latestScreen: async () => svc().latestScreen(),
    screenJob: async (req) => svc().screenJob(req.params.id!),
    cancelScreen: async (req) => svc().cancelScreen(req.params.id!),

    candleStatus: () => svc().candleStatus(),

    listAlerts: () => svc().alerts.list(),
    createAlert: async (req) => Response.json(await svc().alerts.create(parse(eqAlertInputSchema, req.body)), { status: 201 }),
    updateAlert: (req) => svc().alerts.update(req.params.id!, parse(eqAlertInputSchema, req.body)),
    removeAlert: async (req) => {
      await svc().alerts.remove(req.params.id!);
      return undefined;
    },
    alertRuns: () => svc().alerts.runs(),
    alertChannels: () => svc().alerts.notifyStatus(),
    testAlert: () => svc().alerts.test(),
    paperBook: () => svc().alerts.paperBook(),

    startReturns: (req) => svc().startReturns(parse(eqReturnsRequestSchema, req.body)),
    latestReturns: async () => svc().latestReturns(),
    returnsJob: async (req) => svc().returnsJob(req.params.id!),
    cancelReturns: async (req) => svc().cancelReturns(req.params.id!),
  } satisfies Record<string, Handler>;
  return Object.fromEntries(Object.entries(handlers).map(([k, h]) => [k, wrap(h as Handler)])) as Record<keyof typeof handlers, Handler>;
}
