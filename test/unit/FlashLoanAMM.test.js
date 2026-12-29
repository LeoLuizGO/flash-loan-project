import { expect } from "chai";
import hre from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll, openGap, signRequest } from "../../scripts/lib.js";

const { ethers } = hre;
const e = ethers.parseEther;
const encodeMinProfit = (value) => ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [value]);

describe("FlashLoanAMM", function () {
  async function fixture() {
    const env = await deployAll();
    await openGap(env.dexA);
    const [, signer, attacker] = await ethers.getSigners();
    return { ...env, signer, attacker };
  }

  describe("arbitrage", function () {
    for (const [symbol, amount] of [["dai", e("10000")], ["weth", e("5")]]) {
      it(`borrows ${symbol.toUpperCase()}, repays Aave with the premium and keeps the quoted profit`, async function () {
        const env = await loadFixture(fixture);
        const { flashLoan, pool, owner } = env;
        const token = env[symbol];

        const [amountOut, debt] = await flashLoan.previewArbitrage(token.target, amount);
        const profit = amountOut - debt;
        expect(profit).to.be.greaterThan(0n);

        const { request, signature } = await signRequest(flashLoan, owner, {
          token: token.target,
          amount,
          minProfit: profit,
        });
        const tx = flashLoan.requestFlashLoan(request, signature);

        await expect(tx).to.changeTokenBalances(token, [flashLoan, pool], [profit, debt - amount]);
        await expect(tx)
          .to.emit(flashLoan, "FlashLoanExecuted")
          .withArgs(token.target, amount, profit, owner.address, owner.address);
      });

      it(`also finds the ${symbol.toUpperCase()} route when the gap is the other way round`, async function () {
        const env = await deployAll();
        await openGap(env.dexB);
        const token = env[symbol];
        const { request, signature } = await signRequest(env.flashLoan, env.owner, { token: token.target, amount });
        await env.flashLoan.requestFlashLoan(request, signature);
        expect(await token.balanceOf(env.flashLoan.target)).to.be.greaterThan(0n);
      });
    }

    it("reverts, leaving balances and nonce untouched, when there is no price gap", async function () {
      const { flashLoan, owner, dai } = await deployAll();
      const { request, signature } = await signRequest(flashLoan, owner, { token: dai.target, amount: e("10000") });

      await expect(flashLoan.requestFlashLoan(request, signature)).to.be.revertedWithCustomError(
        flashLoan,
        "ProfitTooLow"
      );
      expect(await dai.balanceOf(flashLoan.target)).to.equal(0n);
      expect(await flashLoan.usedNonces(owner.address, request.nonce)).to.equal(false);
    });

    it("never pays for a losing trade with profit from earlier ones", async function () {
      const { flashLoan, owner, dai } = await deployAll();
      await dai.transfer(flashLoan.target, e("5000"));
      const { request, signature } = await signRequest(flashLoan, owner, { token: dai.target, amount: e("10000") });
      await expect(flashLoan.requestFlashLoan(request, signature)).to.be.revertedWithCustomError(
        flashLoan,
        "ProfitTooLow"
      );
    });

    it("rejects tokens other than DAI and WETH", async function () {
      const { flashLoan, owner } = await loadFixture(fixture);
      const other = await (await ethers.getContractFactory("MockERC20")).deploy("Other", "OTH");
      const { request, signature } = await signRequest(flashLoan, owner, { token: other.target, amount: 1n });
      await expect(flashLoan.requestFlashLoan(request, signature))
        .to.be.revertedWithCustomError(flashLoan, "UnsupportedToken")
        .withArgs(other.target);
      await expect(flashLoan.previewArbitrage(other.target, 1)).to.be.revertedWithCustomError(
        flashLoan,
        "UnsupportedToken"
      );
    });

    it("cannot be deployed with pools that trade different tokens", async function () {
      const { dai, weth, dexA, provider } = await loadFixture(fixture);
      const swapped = await (await ethers.getContractFactory("DexAMM")).deploy(weth.target, dai.target);
      const factory = await ethers.getContractFactory("FlashLoanAMM");
      await expect(factory.deploy(provider, dexA.target, swapped.target)).to.be.revertedWithCustomError(
        factory,
        "DexTokenMismatch"
      );
    });
  });

  describe("signatures", function () {
    it("lets anyone submit a request signed by an authorized signer", async function () {
      const { flashLoan, signer, attacker: relayer, dai } = await loadFixture(fixture);
      await flashLoan.addSigner(signer.address);
      const { request, signature } = await signRequest(flashLoan, signer, { token: dai.target, amount: e("1000") });

      await expect(flashLoan.connect(relayer).requestFlashLoan(request, signature)).to.emit(
        flashLoan,
        "FlashLoanExecuted"
      );
      expect(await dai.balanceOf(relayer.address)).to.equal(0n);
    });

    it("rejects a signer that was never authorized", async function () {
      const { flashLoan, attacker, dai } = await loadFixture(fixture);
      const { request, signature } = await signRequest(flashLoan, attacker, { token: dai.target, amount: e("1000") });
      await expect(flashLoan.connect(attacker).requestFlashLoan(request, signature))
        .to.be.revertedWithCustomError(flashLoan, "UnauthorizedSigner")
        .withArgs(attacker.address);
    });

    it("rejects a signer after removal", async function () {
      const { flashLoan, signer, dai } = await loadFixture(fixture);
      await flashLoan.addSigner(signer.address);
      const { request, signature } = await signRequest(flashLoan, signer, { token: dai.target, amount: e("1000") });
      await expect(flashLoan.removeSigner(signer.address)).to.emit(flashLoan, "SignerRemoved").withArgs(signer.address);
      await expect(flashLoan.requestFlashLoan(request, signature)).to.be.revertedWithCustomError(
        flashLoan,
        "UnauthorizedSigner"
      );
    });

    it("rejects a request if any signed field changes", async function () {
      const { flashLoan, owner, dai, weth } = await loadFixture(fixture);
      const { request, signature } = await signRequest(flashLoan, owner, {
        token: dai.target,
        amount: e("1000"),
        minProfit: 1n,
      });
      const changes = {
        token: weth.target,
        amount: e("2000"),
        minProfit: 0n,
        nonce: 2n,
        deadline: request.deadline + 1n,
      };
      for (const [field, value] of Object.entries(changes)) {
        await expect(
          flashLoan.requestFlashLoan({ ...request, [field]: value }, signature),
          field
        ).to.be.revertedWithCustomError(flashLoan, "UnauthorizedSigner");
      }
    });

    it("rejects a replay", async function () {
      const { flashLoan, owner, dai } = await loadFixture(fixture);
      const { request, signature } = await signRequest(flashLoan, owner, { token: dai.target, amount: e("1000") });
      await flashLoan.requestFlashLoan(request, signature);
      await expect(flashLoan.requestFlashLoan(request, signature))
        .to.be.revertedWithCustomError(flashLoan, "NonceAlreadyUsed")
        .withArgs(owner.address, request.nonce);
    });

    it("rejects a signature made for another deployment", async function () {
      const { flashLoan, owner, dai, dexA, dexB, provider } = await loadFixture(fixture);
      const twin = await (await ethers.getContractFactory("FlashLoanAMM")).deploy(provider, dexA.target, dexB.target);
      const { request, signature } = await signRequest(twin, owner, { token: dai.target, amount: e("1000") });
      await expect(flashLoan.requestFlashLoan(request, signature)).to.be.revertedWithCustomError(
        flashLoan,
        "UnauthorizedSigner"
      );
    });

    it("rejects an expired request", async function () {
      const { flashLoan, owner, dai } = await loadFixture(fixture);
      const { request, signature } = await signRequest(flashLoan, owner, { token: dai.target, amount: e("1000") });
      await time.increaseTo(request.deadline + 1n);
      await expect(flashLoan.requestFlashLoan(request, signature))
        .to.be.revertedWithCustomError(flashLoan, "RequestExpired")
        .withArgs(request.deadline);
    });

    it("rejects a malformed signature", async function () {
      const { flashLoan, owner, dai } = await loadFixture(fixture);
      const { request } = await signRequest(flashLoan, owner, { token: dai.target, amount: e("1000") });
      await expect(flashLoan.requestFlashLoan(request, "0x1234")).to.be.revertedWithCustomError(
        flashLoan,
        "ECDSAInvalidSignatureLength"
      );
    });
  });

  // Each of these succeeded against the first version of the contract.
  describe("regressions", function () {
    it("blocks a loan requested straight from Aave, which would skip the signature", async function () {
      const { flashLoan, pool, attacker, dai } = await loadFixture(fixture);
      await expect(
        pool.connect(attacker).flashLoanSimple(flashLoan.target, dai.target, e("1000"), encodeMinProfit(0), 0)
      )
        .to.be.revertedWithCustomError(flashLoan, "UnexpectedInitiator")
        .withArgs(attacker.address);
    });

    it("blocks direct calls to executeOperation, which would trade the stored profit", async function () {
      const { flashLoan, attacker, dai } = await loadFixture(fixture);
      await dai.transfer(flashLoan.target, e("5000"));
      await expect(
        flashLoan
          .connect(attacker)
          .executeOperation(dai.target, e("5000"), 0, flashLoan.target, encodeMinProfit(0))
      )
        .to.be.revertedWithCustomError(flashLoan, "CallerNotPool")
        .withArgs(attacker.address);
    });

    it("enforces the signed minimum profit when the price moves after signing", async function () {
      const { flashLoan, owner, dai, dexB } = await loadFixture(fixture);
      const amount = e("10000");
      const [amountOut, debt] = await flashLoan.previewArbitrage(dai.target, amount);
      const { request, signature } = await signRequest(flashLoan, owner, {
        token: dai.target,
        amount,
        minProfit: ((amountOut - debt) * 99n) / 100n,
      });

      await openGap(dexB, "20000"); // someone trades first and narrows the gap

      const [newAmountOut] = await flashLoan.previewArbitrage(dai.target, amount);
      expect(newAmountOut).to.be.greaterThan(debt); // still profitable, but worse than what was signed
      await expect(flashLoan.requestFlashLoan(request, signature))
        .to.be.revertedWithCustomError(flashLoan, "ProfitTooLow")
        .withArgs(newAmountOut, debt + request.minProfit);
    });
  });

  describe("owner functions", function () {
    it("sends the whole balance to the owner", async function () {
      const { flashLoan, owner, dai } = await loadFixture(fixture);
      await dai.transfer(flashLoan.target, e("42"));
      await expect(flashLoan.withdraw(dai.target)).to.changeTokenBalances(dai, [flashLoan, owner], [-e("42"), e("42")]);
    });

    it("keeps withdrawals and signer management away from everyone else, signers included", async function () {
      const { flashLoan, signer, dai } = await loadFixture(fixture);
      await flashLoan.addSigner(signer.address);
      const asSigner = flashLoan.connect(signer);
      for (const call of [
        () => asSigner.withdraw(dai.target),
        () => asSigner.addSigner(signer.address),
        () => asSigner.removeSigner(signer.address),
      ]) {
        await expect(call()).to.be.revertedWithCustomError(flashLoan, "OwnableUnauthorizedAccount");
      }
    });
  });
});
