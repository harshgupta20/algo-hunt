/**
 * The REST API surface (served by src/app/api/[...path]/route.ts). Paths are
 * relative to /api. Register literal segments before `:param` siblings.
 */
import type { AppContext } from './context';
import { Router } from './http';
import { preferencesController } from './controllers/preferencesController';
import { kiteController } from './controllers/kiteController';
import { upstoxController } from './controllers/upstoxController';
import { marketController } from './controllers/marketController';
import { v2Controller } from './controllers/v2Controller';
import { equityController } from './controllers/equityController';
import { aiController } from './controllers/aiController';
import { journalController } from './controllers/journalController';
import { copilotController } from './controllers/copilotController';

export function createRouter(ctx: AppContext): Router {
  const r = new Router();

  r.get('/health', async () => {
    const kite = await ctx.kiteAuth.status();
    return { status: 'ok', store: 'postgres', kite: kite.state };
  });

  // Equity — NSE cash stocks: its own strategies, watchlists, backtests, screens and returns (independent of V2)
  const eq = equityController(ctx);
  r.get('/equity/stocks', eq.stocks);
  r.get('/equity/presets', eq.presets);
  r.get('/equity/templates', eq.templates);
  r.get('/equity/strategies', eq.listStrategies);
  r.post('/equity/strategies', eq.createStrategy);
  r.post('/equity/strategies/validate', eq.validate); // before /equity/strategies/:id
  r.get('/equity/strategies/:id', eq.getStrategy);
  r.put('/equity/strategies/:id', eq.updateStrategy);
  r.delete('/equity/strategies/:id', eq.removeStrategy);
  r.post('/equity/strategies/:id/duplicate', eq.duplicateStrategy);
  r.get('/equity/watchlists', eq.listWatchlists);
  r.post('/equity/watchlists', eq.createWatchlist);
  r.put('/equity/watchlists/:id', eq.updateWatchlist);
  r.delete('/equity/watchlists/:id', eq.removeWatchlist);
  r.post('/equity/backtests', eq.startBacktest);
  r.get('/equity/backtests/latest', eq.latestBacktest); // before /equity/backtests/:id
  r.get('/equity/backtests/:id', eq.backtestJob);
  r.delete('/equity/backtests/:id', eq.cancelBacktest);
  r.post('/equity/exit-comparisons', eq.startExitComparison);
  r.get('/equity/exit-comparisons/latest', eq.latestExitComparison); // before /equity/exit-comparisons/:id
  r.get('/equity/exit-comparisons/:id', eq.exitComparisonJob);
  r.delete('/equity/exit-comparisons/:id', eq.cancelExitComparison);
  r.post('/equity/rise-studies', eq.startRiseStudy);
  r.get('/equity/rise-studies/latest', eq.latestRiseStudy); // before /equity/rise-studies/:id
  r.get('/equity/rise-studies/:id', eq.riseStudyJob);
  r.delete('/equity/rise-studies/:id', eq.cancelRiseStudy);
  r.get('/equity/candles', eq.candles);
  r.get('/equity/backtest-history', eq.backtestHistory);
  r.get('/equity/backtest-history/:id', eq.backtestRecord);
  r.delete('/equity/backtest-history/:id', eq.removeBacktestRecord);
  r.post('/equity/screens', eq.startScreen);
  r.get('/equity/screens/latest', eq.latestScreen); // before /equity/screens/:id
  r.get('/equity/screens/:id', eq.screenJob);
  r.delete('/equity/screens/:id', eq.cancelScreen);
  r.post('/equity/returns', eq.startReturns);
  r.get('/equity/returns/latest', eq.latestReturns); // before /equity/returns/:id
  r.get('/equity/returns/:id', eq.returnsJob);
  r.delete('/equity/returns/:id', eq.cancelReturns);
  r.get('/equity/candles/status', eq.candleStatus);
  r.get('/equity/alerts', eq.listAlerts);
  r.post('/equity/alerts', eq.createAlert);
  r.get('/equity/alerts/runs', eq.alertRuns); // before /equity/alerts/:id
  r.get('/equity/alerts/channels', eq.alertChannels);
  r.post('/equity/alerts/test', eq.testAlert);
  r.get('/equity/paper', eq.paperBook);
  r.put('/equity/alerts/:id', eq.updateAlert);
  r.delete('/equity/alerts/:id', eq.removeAlert);

  // Journal — the trader's own trades across accounts (entered here or read from a Google Form's sheet)
  const jr = journalController(ctx);
  r.get('/journal', jr.state);
  r.put('/journal/settings', jr.saveSettings);
  r.post('/journal/orders', jr.addOrder);
  r.post('/journal/orders/edit', jr.editRows); // before /journal/orders/:id
  r.put('/journal/orders/:id', jr.updateOrder);
  r.delete('/journal/orders/:id', jr.removeOrder);
  r.post('/journal/sources/preview', jr.preview); // before /journal/sources/:id/sync
  r.post('/journal/sources/:id/sync', jr.sync);
  r.get('/journal/quotes', jr.quotes);
  r.get('/journal/benchmarks', jr.benchmarks);

  // The trading AI assistant (Groq) — works through the Equity service's tools
  const ai = aiController(ctx);
  r.get('/ai/status', ai.status);
  r.post('/ai/fill', ai.fill);
  r.get('/ai/conversations', ai.list);
  r.post('/ai/conversations', ai.send);
  r.get('/ai/conversations/:id', ai.get);
  r.post('/ai/conversations/:id/stop', ai.stop);
  r.delete('/ai/conversations/:id', ai.remove);

  // V2 — product-agnostic strategies + product connections
  const v2 = v2Controller(ctx);
  r.get('/v2/status', v2.status);
  r.get('/v2/live', v2.live);
  r.get('/v2/products', v2.products);
  r.post('/v2/products/sync', v2.syncProducts);
  r.get('/v2/products/counts', v2.productCounts); // before /v2/products/:id
  r.get('/v2/products/:id', v2.product);
  r.get('/v2/strategies', v2.listStrategies);
  r.post('/v2/strategies', v2.createStrategy);
  r.post('/v2/strategies/validate', v2.validateStrategy);
  r.get('/v2/strategies/:id', v2.getStrategy);
  r.put('/v2/strategies/:id', v2.updateStrategy);
  r.delete('/v2/strategies/:id', v2.removeStrategy);
  r.post('/v2/strategies/:id/duplicate', v2.duplicateStrategy);
  r.get('/v2/strategies/:id/versions', v2.versions);
  r.post('/v2/strategies/:id/connections/enable', v2.enableStrategyConnections);
  r.post('/v2/strategies/:id/connections/disable', v2.disableStrategyConnections);
  r.get('/v2/connections', v2.listConnections);
  r.post('/v2/connections', v2.createConnections);
  r.post('/v2/connections/validate', v2.validateConnection);
  r.post('/v2/connections/preview', v2.previewConnection);
  r.post('/v2/connections/explain', v2.explainDraft);
  r.put('/v2/connections/:id', v2.updateConnection);
  r.delete('/v2/connections/:id', v2.removeConnection);
  r.post('/v2/connections/:id/enable', v2.enableConnection);
  r.post('/v2/connections/:id/disable', v2.disableConnection);
  r.get('/v2/connections/:id/units', v2.units);
  r.post('/v2/connections/:id/explain', v2.explainConnection);
  r.post('/v2/compare', v2.compare);
  r.post('/v2/backtest', v2.backtest);
  r.post('/v2/backtest/jobs', v2.startBacktest);
  r.get('/v2/backtest/jobs/latest', v2.latestBacktestJob); // before /v2/backtest/jobs/:id
  r.get('/v2/backtest/jobs/:id', v2.backtestJob);
  r.delete('/v2/backtest/jobs/:id', v2.cancelBacktest);
  // Upstox: the login every NSE / BSE contract a backtest reads needs
  r.get('/v2/upstox/status', v2.optionsStatus);
  r.post('/v2/upstox/logout', v2.optionsLogout);
  r.get('/v2/alerts', v2.alerts);
  r.get('/v2/alerts/feed', v2.alertFeed); // before /v2/alerts/:id
  r.get('/v2/alerts/counts', v2.alertCounts);
  r.get('/v2/alerts/:id', v2.alert);
  r.post('/v2/alerts/:id/acknowledge', v2.acknowledge);
  r.get('/v2/signals', v2.signals);
  r.get('/v2/signals/counts', v2.signalCounts);
  r.post('/v2/scan', v2.scan);
  r.get('/v2/scan-runs', v2.scanRuns);
  r.get('/v2/paper/plans/:id', v2.paperPlan);
  r.put('/v2/paper/plans/:id', v2.savePaperPlan);
  r.get('/v2/paper/summary', v2.paperSummary);
  r.get('/v2/paper/settings', v2.paperSettings);
  r.put('/v2/paper/connections/:id', v2.saveConnectionPaper);
  r.delete('/v2/paper/connections/:id', v2.resetConnectionPaper);
  r.get('/v2/paper/trades', v2.paperTrades);
  r.get('/v2/paper/counts', v2.paperCounts);
  r.get('/v2/paper/sync', v2.paperSync);
  r.get('/v2/paper/trades/:id/path', v2.paperTradePath);
  r.post('/v2/paper/trades/:id/close', v2.closePaperTrade);
  r.delete('/v2/paper/strategies/:id/trades', v2.resetPaper);
  r.get('/v2/settings', v2.settings);
  r.put('/v2/settings', v2.saveSettings);
  r.get('/v2/calendar', v2.calendar);
  r.put('/v2/calendar', v2.saveCalendar);
  r.get('/v2/channels', v2.channels);
  r.post('/v2/channels/test', v2.testChannel);
  r.get('/v2/channels/telegram/chats', v2.telegramChats);
  r.get('/v2/channels/telegram/bot', v2.telegramBot);
  r.get('/v2/database', v2.database);
  r.put('/v2/database/history', v2.setHistory);

  // Co-pilot — a virtual-money F&O account that trades the managed strategies' alerts inside the risk rules
  const cp = copilotController(ctx);
  r.get('/copilot', cp.state);
  r.put('/copilot/settings', cp.saveSettings);
  r.post('/copilot/start-over', cp.startOver);
  r.post('/copilot/trades/:id/close', cp.close);
  r.post('/copilot/straddle', cp.startStraddle);
  r.get('/copilot/straddle/latest', cp.latestStraddle);
  r.get('/copilot/straddle/:id', cp.straddleJob);
  r.post('/copilot/straddle/:id/cancel', cp.cancelStraddle);
  r.get('/copilot/straddle/:id/chart/:n', cp.straddleChart);

  const prefs = preferencesController(ctx);
  r.get('/preferences', prefs.get);
  r.put('/preferences', prefs.save);

  // Market eagle view: indices, sectors, stocks, movers, F&O, world, news, calendar (read-only).
  const market = marketController(ctx);
  r.get('/market/overview', market.overview);
  r.get('/market/map', market.map);
  r.get('/market/movers', market.movers);
  r.get('/market/options', market.options);
  r.get('/market/global', market.global);
  r.get('/market/news', market.news);
  r.get('/market/calendar', market.calendar);
  r.get('/market/company/:symbol', market.company);

  // Kite Connect OAuth: status, login redirect, callback, token submit, logout.
  const kite = kiteController(ctx);
  r.get('/kite/status', kite.status);
  r.get('/kite/login', kite.login);
  r.get('/kite/login-url', kite.loginUrlJson);
  r.get('/kite/callback', kite.callback);
  r.post('/kite/session', kite.session);
  r.post('/kite/logout', kite.logout);

  // Upstox login (V2 Options backtest: expired contracts).
  const upstox = upstoxController(ctx);
  r.get('/upstox/status', upstox.status);
  r.get('/upstox/login', upstox.login);
  r.get('/upstox/login-url', upstox.loginUrlJson);
  r.post('/upstox/session', upstox.session);
  r.post('/upstox/logout', upstox.logout);

  return r;
}
