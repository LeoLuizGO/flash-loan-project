import { AMMInfo, DexInfo } from '../types';
import { AAVE_FLASH_LOAN_FEE_BPS, DAI_ADDRESS } from './constants';

const BPS = BigInt(10000);

/** Same formula as DexAMM: x * y = k with a 0.3% fee. */
export function getAmountOut(amountIn: bigint, reserveIn: bigint, reserveOut: bigint): bigint {
  const withFee = (amountIn * BigInt(997)) / BigInt(1000);
  return (reserveOut * withFee) / (reserveIn + withFee);
}

export const quoteBuyWETH = (dex: DexInfo, daiIn: bigint) =>
  getAmountOut(daiIn, dex.daiBalance, dex.wethBalance);

export const quoteSellWETH = (dex: DexInfo, wethIn: bigint) =>
  getAmountOut(wethIn, dex.wethBalance, dex.daiBalance);

/** `value` minus a tolerance in basis points. */
export const applySlippage = (value: bigint, bps: number) => (value * (BPS - BigInt(bps))) / BPS;

/** Mirrors FlashLoanAMM.previewArbitrage, with the intermediate steps for display. */
export function quoteArbitrage({ dexA, dexB }: AMMInfo, token: string, amount: bigint) {
  const isDAI = token === DAI_ADDRESS;
  const cheapWeth = dexA.price > dexB.price ? dexA : dexB;
  const expensiveWeth = cheapWeth === dexA ? dexB : dexA;
  const [first, second] = isDAI ? [cheapWeth, expensiveWeth] : [expensiveWeth, cheapWeth];

  const middle = isDAI ? quoteBuyWETH(first, amount) : quoteSellWETH(first, amount);
  const amountOut = isDAI ? quoteSellWETH(second, middle) : quoteBuyWETH(second, middle);
  const fee = (amount * BigInt(AAVE_FLASH_LOAN_FEE_BPS) + BPS / BigInt(2)) / BPS;

  return { first, second, middle, amountOut, fee, debt: amount + fee, profit: amountOut - amount - fee };
}
