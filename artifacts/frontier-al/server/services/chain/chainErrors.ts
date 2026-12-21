/**
 * Errors that mean "the chain could not be checked", not "the mint failed".
 *
 * A mint that cannot be verified must not count toward the refund limit and must
 * not be refunded: the outcome on chain is unknown until it is reconciled. Kept in
 * its own module so the mint path and the retry worker share one class.
 */
export class ChainUnverifiedError extends Error {
  readonly kind = "chain_unverified" as const;

  constructor(reason: string) {
    super(`chain_unverified: ${reason}`);
    this.name = "ChainUnverifiedError";
  }
}
