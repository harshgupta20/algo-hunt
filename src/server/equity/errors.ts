import type { ValidationIssue } from '@/shared/equity';

/** An equity request the trader can fix (status = the HTTP status the API answers with). */
export class EquityError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues?: ValidationIssue[],
  ) {
    super(message);
    this.name = 'EquityError';
  }
}
