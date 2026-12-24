import type { StrategyResult } from './account.ts'
import type { IsoDate } from './dates.ts'
import type { Day } from './market.ts'
import { buyDips, dollarCostAveraging, lumpSum, type DcaOptions, type DipOptions } from './strategies.ts'

export interface SimulationOptions {
  dca?: DcaOptions
  dips?: DipOptions
}

export interface Simulation {
  lumpSum: StrategyResult
  dollarCostAveraging: StrategyResult
  buyDips: StrategyResult
}

/** The three strategies, same start and same money. */
export function simulate(days: Day[], startDate: IsoDate, amount: number, options: SimulationOptions = {}): Simulation {
  return {
    lumpSum: lumpSum(days, startDate, amount),
    dollarCostAveraging: dollarCostAveraging(days, startDate, amount, options.dca),
    buyDips: buyDips(days, startDate, amount, options.dips),
  }
}
