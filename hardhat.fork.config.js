import "dotenv/config";
import base from "./hardhat.config.js";

const url = process.env.MAINNET_RPC_URL;
if (!url) throw new Error("Set MAINNET_RPC_URL in .env to use the mainnet fork (see .env.example)");

/** Same project on a fork of Ethereum mainnet, with the real Aave V3, DAI and WETH. */
export default {
  ...base,
  networks: {
    ...base.networks,
    hardhat: { forking: { url, blockNumber: 18000000 } },
  },
  paths: { tests: "./test/fork" },
};
