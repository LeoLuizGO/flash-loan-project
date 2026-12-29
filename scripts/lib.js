import hre from "hardhat";

const { ethers, network } = hre;
const e = ethers.parseEther;

export const MAINNET = {
  aaveProvider: "0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e",
  dai: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
  weth: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
};

export const isFork = async () => (await ethers.provider.getCode(MAINNET.aaveProvider)) !== "0x";

const erc20 = (address) => ethers.getContractAt("@openzeppelin/contracts/token/ERC20/IERC20.sol:IERC20", address);

/** Local network: mock DAI, WETH and Aave pool, with the pool funded. */
async function mockEnvironment(owner) {
  const token = await ethers.getContractFactory("MockERC20");
  const dai = await token.deploy("Dai Stablecoin", "DAI");
  const weth = await token.deploy("Wrapped Ether", "WETH");
  const pool = await (await ethers.getContractFactory("MockAavePool")).deploy();

  await dai.mint(pool.target, e("10000000"));
  await weth.mint(pool.target, e("10000"));
  await dai.mint(owner.address, e("5000000"));
  await weth.mint(owner.address, e("5000"));
  return { dai, weth, provider: pool.target, pool };
}

/** Mainnet fork: real Aave V3, DAI and WETH. The owner is given a balance of both tokens. */
async function forkEnvironment(owner) {
  const dai = await erc20(MAINNET.dai);
  const weth = await erc20(MAINNET.weth);

  const wrapper = new ethers.Contract(MAINNET.weth, ["function deposit() payable"], owner);
  await (await wrapper.deposit({ value: e("2000") })).wait();

  // DAI keeps balances in storage slot 2. Writing it directly avoids depending on whale accounts.
  // This has to come after a first local block: Hardhat cannot override storage on the forked one.
  const slot = ethers.solidityPackedKeccak256(["uint256", "uint256"], [owner.address, 2]);
  await network.provider.send("hardhat_setStorageAt", [
    MAINNET.dai,
    ethers.stripZerosLeft(slot),
    ethers.zeroPadValue(ethers.toBeHex(e("5000000")), 32),
  ]);

  const provider = await ethers.getContractAt("IPoolAddressesProvider", MAINNET.aaveProvider);
  const pool = await ethers.getContractAt("IPool", await provider.getPool());
  return { dai, weth, provider: MAINNET.aaveProvider, pool };
}

/**
 * Deploys two pools and the flash loan contract.
 * Defaults to the same reserves in both pools, so there is no arbitrage yet.
 */
export async function deployAll({ reservesA = ["1000000", "500"], reservesB = ["1000000", "500"] } = {}) {
  const [owner] = await ethers.getSigners();
  const env = (await isFork()) ? await forkEnvironment(owner) : await mockEnvironment(owner);

  const DexAMM = await ethers.getContractFactory("DexAMM");
  const pools = [];
  for (const [daiAmount, wethAmount] of [reservesA, reservesB]) {
    const dex = await DexAMM.deploy(env.dai.target, env.weth.target);
    await (await env.dai.approve(dex.target, ethers.MaxUint256)).wait();
    await (await env.weth.approve(dex.target, ethers.MaxUint256)).wait();
    await (await dex.addLiquidity(e(daiAmount), e(wethAmount))).wait();
    pools.push(dex);
  }
  const [dexA, dexB] = pools;

  const FlashLoanAMM = await ethers.getContractFactory("FlashLoanAMM");
  const flashLoan = await FlashLoanAMM.deploy(env.provider, dexA.target, dexB.target);
  await flashLoan.waitForDeployment();

  return { owner, ...env, dexA, dexB, flashLoan };
}

/** Buys WETH on one pool, which makes WETH more expensive there. */
export async function openGap(dex, daiAmount = "100000") {
  await (await dex.buyWETH(e(daiAmount), 0)).wait();
}

export const REQUEST_TYPES = {
  FlashLoanRequest: [
    { name: "token", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "minProfit", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

/** Fills in the optional fields and signs the request (EIP-712). */
export async function signRequest(flashLoan, signer, { token, amount, minProfit = 0n, nonce = 1n, deadline }) {
  const block = await ethers.provider.getBlock("latest");
  const request = { token, amount, minProfit, nonce, deadline: deadline ?? BigInt(block.timestamp + 600) };
  const domain = {
    name: "FlashLoanAMM",
    version: "1",
    chainId: (await ethers.provider.getNetwork()).chainId,
    verifyingContract: flashLoan.target,
  };
  return { request, signature: await signer.signTypedData(domain, REQUEST_TYPES, request) };
}
