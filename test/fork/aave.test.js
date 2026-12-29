import { expect } from "chai";
import hre from "hardhat";
import { deployAll, isFork, openGap, signRequest } from "../../scripts/lib.js";

const { ethers } = hre;

// Real Aave V3 pool, DAI and WETH at block 18,000,000. Run with: npm run test:fork
describe("Mainnet fork", function () {
  before(async function () {
    expect(await isFork()).to.equal(true);
  });

  for (const [symbol, amount] of [["dai", "10000"], ["weth", "5"]]) {
    it(`borrows ${symbol.toUpperCase()} from Aave V3 and ends with exactly the quoted profit`, async function () {
      const env = await deployAll();
      await openGap(env.dexA);
      const token = env[symbol];
      const parsed = ethers.parseEther(amount);

      const [amountOut, debt] = await env.flashLoan.previewArbitrage(token.target, parsed);
      const { request, signature } = await signRequest(env.flashLoan, env.owner, {
        token: token.target,
        amount: parsed,
        minProfit: amountOut - debt,
      });
      await env.flashLoan.requestFlashLoan(request, signature);
      expect(await token.balanceOf(env.flashLoan.target)).to.equal(amountOut - debt);
    });
  }

  it("blocks an unsigned loan requested straight from the real Aave pool", async function () {
    const { flashLoan, pool, dai, dexA } = await deployAll();
    await openGap(dexA);
    const [, attacker] = await ethers.getSigners();
    const params = ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [0]);
    await expect(
      pool.connect(attacker).flashLoanSimple(flashLoan.target, dai.target, ethers.parseEther("1000"), params, 0)
    ).to.be.revertedWithCustomError(flashLoan, "UnexpectedInitiator");
  });
});
