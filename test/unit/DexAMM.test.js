import { expect } from "chai";
import hre from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll } from "../../scripts/lib.js";

const { ethers } = hre;
const e = ethers.parseEther;

// x * y = k with a 0.3% fee, written separately from the contract
const amountOut = (amountIn, reserveIn, reserveOut) => {
  const withFee = (amountIn * 997n) / 1000n;
  return (reserveOut * withFee) / (reserveIn + withFee);
};

describe("DexAMM", function () {
  async function fixture() {
    const env = await deployAll({ reservesA: ["100000", "50"] });
    const [, user] = await ethers.getSigners();
    await env.dai.mint(user.address, e("10000"));
    await env.weth.mint(user.address, e("10"));
    await env.dai.connect(user).approve(env.dexA.target, ethers.MaxUint256);
    await env.weth.connect(user).approve(env.dexA.target, ethers.MaxUint256);
    return { ...env, dex: env.dexA, user };
  }

  it("prices WETH from the reserves", async function () {
    const { dex } = await loadFixture(fixture);
    expect(await dex.getPrice()).to.equal(e("0.0005")); // 50 / 100,000
    expect(await dex.getDAIBalance()).to.equal(e("100000"));
    expect(await dex.getWETHBalance()).to.equal(e("50"));
  });

  it("swaps DAI for WETH following x * y = k minus the fee", async function () {
    const { dex, dai, weth, user } = await loadFixture(fixture);
    const expected = amountOut(e("1000"), e("100000"), e("50"));

    const tx = dex.connect(user).buyWETH(e("1000"), expected);
    await expect(tx).to.changeTokenBalances(dai, [user, dex], [-e("1000"), e("1000")]);
    await expect(tx).to.changeTokenBalances(weth, [user, dex], [expected, -expected]);
    await expect(tx).to.emit(dex, "Swap").withArgs(user.address, dai.target, e("1000"), expected);
  });

  it("swaps WETH for DAI following x * y = k minus the fee", async function () {
    const { dex, dai, weth, user } = await loadFixture(fixture);
    const expected = amountOut(e("1"), e("50"), e("100000"));

    const tx = dex.connect(user).sellWETH(e("1"), expected);
    await expect(tx).to.changeTokenBalances(weth, [user, dex], [-e("1"), e("1")]);
    await expect(tx).to.changeTokenBalances(dai, [user, dex], [expected, -expected]);
  });

  it("never lets k decrease", async function () {
    const { dex, user } = await loadFixture(fixture);
    const k = async () => (await dex.daiBalance()) * (await dex.wethBalance());
    let previous = await k();
    for (const swap of ["buyWETH", "sellWETH", "buyWETH", "sellWETH"]) {
      await dex.connect(user)[swap](e("1.2345"), 0);
      const current = await k();
      expect(current).to.be.greaterThanOrEqual(previous);
      previous = current;
    }
  });

  it("reverts when the output is below the caller's minimum", async function () {
    const { dex, user } = await loadFixture(fixture);
    const out = await dex.quoteBuyWETH(e("1000"));
    await expect(dex.connect(user).buyWETH(e("1000"), out + 1n))
      .to.be.revertedWithCustomError(dex, "SlippageTooHigh")
      .withArgs(out, out + 1n);

    const daiOut = await dex.quoteSellWETH(e("1"));
    await expect(dex.connect(user).sellWETH(e("1"), daiOut + 1n))
      .to.be.revertedWithCustomError(dex, "SlippageTooHigh")
      .withArgs(daiOut, daiOut + 1n);
  });

  it("ignores tokens sent directly to the contract when pricing", async function () {
    const { dex, dai, user } = await loadFixture(fixture);
    const before = await dex.getPrice();
    await dai.connect(user).transfer(dex.target, e("5000"));
    expect(await dex.getPrice()).to.equal(before);
  });

  it("rejects zero amounts, empty pools and liquidity from other accounts", async function () {
    const { dex, dai, weth, user } = await loadFixture(fixture);
    await expect(dex.connect(user).buyWETH(0, 0)).to.be.revertedWithCustomError(dex, "ZeroAmount");
    await expect(dex.addLiquidity(0, 1)).to.be.revertedWithCustomError(dex, "ZeroAmount");
    await expect(dex.connect(user).addLiquidity(1, 1)).to.be.revertedWithCustomError(
      dex,
      "OwnableUnauthorizedAccount"
    );

    const empty = await (await ethers.getContractFactory("DexAMM")).deploy(dai.target, weth.target);
    await expect(empty.getPrice()).to.be.revertedWithCustomError(empty, "NoLiquidity");
    await expect(empty.quoteBuyWETH(1)).to.be.revertedWithCustomError(empty, "NoLiquidity");
  });
});
