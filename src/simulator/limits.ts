// The simulator's limit sentences, in one place so that every block that shows results can show the limits that apply to it.

export const LIMITS = [
  'No taxes and no fees are taken off.',
  'Inflation is not taken into account.',
  'Cash that is waiting to be invested earns nothing.',
  'Exchange rates are reference rates (European Central Bank), not the rate a bank or broker would give you.',
  "China's yearly foreign-exchange quota is not modelled.",
  'This is a hypothetical investment in the index itself, not in a particular fund.',
  'It shows what happened in the past period above. The past does not predict the future.',
  'The dip plans are tested only on the period of data in this page. A short history contains few large falls, so it says little about how such a plan behaves in general.',
  "We price purchases triggered by dip signals at the next trading day's close, and a real fund purchase could get a different price.",
]

/** The complete list of limits on one line, kept in sight directly under the results. The full sentences are in the "Limits" disclosure. */
export const LIMITS_LINE =
  "No taxes, fees or inflation · waiting cash earns nothing · reference exchange rates · China's yearly foreign-exchange quota not modelled · hypothetical index investment · one past period only."

/** The limit that applies wherever dip signals are involved (the last of `LIMITS`). */
export const SIGNAL_TIMING_LIMIT = LIMITS[8]
