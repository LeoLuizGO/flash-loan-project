import { ethers } from 'ethers';

const MESSAGES: Record<string, string> = {
  ProfitTooLow:
    'The profit is below the minimum you signed. The price moved or there is no gap: sign again, or run "npm run gap".',
  UnauthorizedSigner: 'This account is not an authorized signer.',
  NonceAlreadyUsed: 'This signature was already used. Generate a new one.',
  RequestExpired: 'This signature has expired. Generate a new one.',
  OwnableUnauthorizedAccount: 'Only the contract owner can do this.',
  SlippageTooHigh: 'The output is below your minimum. Try again or increase the slippage tolerance.',
};

/** Turns wallet and contract errors into something a person can act on. */
export function describeError(err: any, contract?: ethers.Contract | null): string {
  if (err?.code === 'ACTION_REJECTED' || err?.code === 4001) return 'Request rejected in the wallet.';
  if (err?.code === -32002 || err?.error?.code === -32002) {
    return 'MetaMask already has a pending request. Open the MetaMask window to answer it.';
  }
  // ethers does not decode custom errors raised while estimating gas, so do it here
  const name = err?.revert?.name ?? (err?.data && contract?.interface.parseError(err.data)?.name);
  return MESSAGES[name] || name || err?.reason || err?.shortMessage || err?.message || 'Unknown error';
}
