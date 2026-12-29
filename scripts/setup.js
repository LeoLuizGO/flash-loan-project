/**
 * Deploys everything to a running node, opens a price gap and points the frontend at the contracts.
 * Run: npm run node   (terminal 1)
 *      npm run setup  (terminal 2)
 */
import fs from "node:fs";
import hre from "hardhat";
import { deployAll, isFork, openGap } from "./lib.js";

const { formatEther } = hre.ethers;

const { owner, dai, weth, dexA, dexB, flashLoan } = await deployAll();
await openGap(dexA);

const addresses = {
  flashLoan: flashLoan.target,
  dexA: dexA.target,
  dexB: dexB.target,
  dai: dai.target,
  weth: weth.target,
};
fs.writeFileSync("deployment.json", JSON.stringify(addresses, null, 2) + "\n");
fs.writeFileSync(
  "frontend/.env.local",
  [
    `REACT_APP_FLASH_LOAN_ADDRESS=${addresses.flashLoan}`,
    `REACT_APP_DAI_ADDRESS=${addresses.dai}`,
    `REACT_APP_WETH_ADDRESS=${addresses.weth}`,
    "",
  ].join("\n")
);

// Keep the frontend ABIs in step with the contracts
for (const name of ["FlashLoanAMM", "DexAMM"]) {
  const { abi } = await hre.artifacts.readArtifact(name);
  fs.writeFileSync(`frontend/src/contracts/${name}.json`, JSON.stringify(abi, null, 2) + "\n");
}

console.log(`Mode: ${(await isFork()) ? "mainnet fork" : "local mocks"}`);
console.table(addresses);
console.log(`Price on DEX A: ${formatEther(await dexA.getPrice())} WETH per DAI`);
console.log(`Price on DEX B: ${formatEther(await dexB.getPrice())} WETH per DAI`);
console.log(`Owner and authorized signer: ${owner.address}`);
console.log("Wrote deployment.json and frontend/.env.local. Restart the frontend if it is running.");
