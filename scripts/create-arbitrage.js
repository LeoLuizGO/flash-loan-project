/**
 * Moves the price on DEX A again, after an arbitrage has closed the gap.
 * Run: npm run gap
 */
import fs from "node:fs";
import hre from "hardhat";
import { openGap } from "./lib.js";

const { ethers } = hre;

const { dexA, dexB } = JSON.parse(fs.readFileSync("deployment.json", "utf-8"));
const a = await ethers.getContractAt("DexAMM", dexA);
const b = await ethers.getContractAt("DexAMM", dexB);

await openGap(a);

console.log(`Price on DEX A: ${ethers.formatEther(await a.getPrice())} WETH per DAI`);
console.log(`Price on DEX B: ${ethers.formatEther(await b.getPrice())} WETH per DAI`);
