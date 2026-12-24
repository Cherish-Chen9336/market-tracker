export type CalcErrorCode =
  | 'invalid-input'
  | 'start-outside-data'
  | 'window-exceeds-data'
  | 'missing-rate'
  | 'bad-data'

/** A clear, plain-English failure. The calculation code throws this instead of returning a made-up number. */
export class CalcError extends Error {
  readonly code: CalcErrorCode
  constructor(code: CalcErrorCode, message: string) {
    super(message)
    this.name = 'CalcError'
    this.code = code
  }
}
