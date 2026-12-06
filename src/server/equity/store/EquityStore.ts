/**
 * Equity persistence: strategies and watchlists (small, changed by hand), the backtest history (a line per
 * finished backtest + its packed result), alerts and the checks that found stocks. Candles and screens never
 * touch the database; paper trades are computed from the alert runs.
 */
import type { EqAlert, EqAlertInput, EqAlertRun, EqAlertState, EqBacktestRecord, EqBacktestRun, EqStrategy, EqStrategyDefinition, EqWatchlist } from '@/shared/equity';

export interface WatchlistInput {
  name: string;
  symbols: string[];
}

/** A finished backtest to keep: its history line (id / kept / bytes are the store's) + request + result. */
export interface BacktestInput {
  run: Omit<EqBacktestRun, 'id' | 'kept' | 'bytes'>;
  request: EqBacktestRecord['request'];
  result: NonNullable<EqBacktestRecord['result']>;
}

/** An alert as stored (strategyId '' = the strategy was deleted; the service adds its current name). */
export type StoredAlert = Omit<EqAlert, 'strategyName'>;
/** A check that found stocks, with the strategy as it was then. */
export type StoredAlertRun = EqAlertRun & { definition: EqStrategyDefinition };

export const EMPTY_ALERT_STATE: EqAlertState = { checked: null, lastRunAt: null, lastHits: 0, error: null };

export interface EquityStore {
  strategies: {
    list(): Promise<EqStrategy[]>;
    get(id: string): Promise<EqStrategy | null>;
    create(definition: EqStrategyDefinition): Promise<EqStrategy>;
    /** Saves a new version (version + 1); null when it doesn't exist. */
    update(id: string, definition: EqStrategyDefinition): Promise<EqStrategy | null>;
    remove(id: string): Promise<boolean>;
  };
  watchlists: {
    list(): Promise<EqWatchlist[]>;
    get(id: string): Promise<EqWatchlist | null>;
    create(input: WatchlistInput): Promise<EqWatchlist>;
    update(id: string, input: WatchlistInput): Promise<EqWatchlist | null>;
    remove(id: string): Promise<boolean>;
  };
  backtests: {
    /** The history, newest first — lines only (no results). */
    list(): Promise<EqBacktestRun[]>;
    /** One entry with its request and result (unpacked). */
    get(id: string): Promise<EqBacktestRecord | null>;
    add(input: BacktestInput): Promise<EqBacktestRun>;
    remove(id: string): Promise<boolean>;
  };
  alerts: {
    list(): Promise<StoredAlert[]>;
    get(id: string): Promise<StoredAlert | null>;
    create(input: EqAlertInput): Promise<StoredAlert>;
    update(id: string, input: EqAlertInput): Promise<StoredAlert | null>;
    /** After each check (the config is untouched). */
    setState(id: string, state: EqAlertState): Promise<void>;
    /** Also removes its runs (and so its paper trades). */
    remove(id: string): Promise<boolean>;
  };
  alertRuns: {
    /** Every run, newest first. */
    list(): Promise<StoredAlertRun[]>;
    add(run: Omit<StoredAlertRun, 'id'>): Promise<StoredAlertRun>;
  };
}
