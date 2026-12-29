/**
 * The whole flow in one process: deploy, open a price gap, sign, borrow, trade, repay, withdraw.
 * Run: npm run demo
 */
import hre from "hardhat";
import { deployAll, isFork, openGap, signRequest } from "./lib.js";

const { ethers } = hre;
const show = (value) => Number(ethers.formatEther(value)).toLocaleString("en-US", { maximumFractionDigits: 4 });

console.log(`Mode: ${(await isFork()) ? "mainnet fork (real Aave V3)" : "local mocks"}\n`);

const { owner, dai, dexA, dexB, flashLoan } = await deployAll();
await openGap(dexA);
console.log(`1 WETH costs ${show(10n ** 36n / (await dexA.getPrice()))} DAI on DEX A`);
console.log(`1 WETH costs ${show(10n ** 36n / (await dexB.getPrice()))} DAI on DEX B\n`);

const amount = ethers.parseEther("10000");
const [amountOut, debt] = await flashLoan.previewArbitrage(dai.target, amount);
const expected = amountOut - debt;
console.log(`Borrow ${show(amount)} DAI, expected profit ${show(expected)} DAI`);

// Accept at most 1% less profit than quoted. This limit is part of what gets signed.
const { request, signature } = await signRequest(flashLoan, owner, {
  token: dai.target,
  amount,
  minProfit: (expected * 99n) / 100n,
});
const receipt = await (await flashLoan.requestFlashLoan(request, signature)).wait();
console.log(`Executed in one transaction, ${receipt.gasUsed.toLocaleString("en-US")} gas`);

const profit = await dai.balanceOf(flashLoan.target);
await (await flashLoan.withdraw(dai.target)).wait();
console.log(`Profit withdrawn by the owner: ${show(profit)} DAI`);
