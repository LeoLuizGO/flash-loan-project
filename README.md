# Flash Loan AMM

[![CI](https://github.com/LeoLuizGO/flash-loan-project/actions/workflows/ci.yml/badge.svg)](https://github.com/LeoLuizGO/flash-loan-project/actions/workflows/ci.yml)

A smart contract that borrows DAI or WETH from Aave V3 with no collateral, trades a price gap between two exchanges and repays the loan, all in one transaction. If the trade earns less than the minimum profit someone signed for, everything reverts.

Built with Solidity, Hardhat, OpenZeppelin, React and ethers. It is a course project and has not been audited: don't use it with real funds.

![The app after signing a request to borrow 10,000 DAI](docs/app.png)

## Try it

You need Node.js 22. No wallet, API key or `.env` file is required.

```bash
git clone https://github.com/LeoLuizGO/flash-loan-project.git
cd flash-loan-project
npm ci
npm run demo
```

```
Mode: local mocks

1 WETH costs 2,419.34 DAI on DEX A
1 WETH costs 2,000 DAI on DEX B

Borrow 10,000 DAI, expected profit 1,773.0542 DAI
Executed in one transaction, 243,868 gas
Profit withdrawn by the owner: 1,773.0542 DAI
```

The demo opens this price gap on purpose, on pools it deploys itself. It shows the mechanism, not a strategy that makes money on mainnet.

## How it works

```mermaid
sequenceDiagram
    actor S as Authorized signer
    participant F as FlashLoanAMM
    participant A as Aave V3 Pool
    participant X as DEX with cheap WETH
    participant Y as DEX with expensive WETH

    S->>F: previewArbitrage(DAI, 10,000)
    S->>S: sign token, amount, minProfit, nonce, deadline
    S->>F: requestFlashLoan(request, signature)
    F->>F: check signer, nonce and deadline
    F->>A: flashLoanSimple
    A->>F: 10,000 DAI + executeOperation
    F->>X: buy WETH
    F->>Y: sell WETH
    F->>F: revert if profit < minProfit
    A->>F: collect 10,005 DAI
```

| Contract | What it does |
|---|---|
| [`FlashLoanAMM.sol`](contracts/FlashLoanAMM.sol) | Checks the signed request, takes the loan, runs both swaps and keeps the profit until the owner withdraws it |
| [`DexAMM.sol`](contracts/DexAMM.sol) | DAI/WETH exchange with `x * y = k` pricing and a 0.3% fee. Two of them create the price gap |
| [`mocks/`](contracts/mocks) | DAI, WETH and Aave stand-ins for tests and the local demo |

## Security

The first version of this contract, [handed in for the course](https://github.com/LeoLuizGO/flash-loan-project/blob/7ba57d6/contracts/flashloanAMM.sol), required a signature but could be used without one. These are the problems found in a later review. The first three were reproduced against the original code on a mainnet fork, and each now has a [regression test](test/unit/FlashLoanAMM.test.js).

| Problem | Effect | Fix |
|---|---|---|
| `executeOperation` did not check `initiator` | Anyone could call Aave directly, name this contract as the receiver and run a loan with no signature | Only loans started by the contract itself are accepted |
| `executeOperation` did not check `msg.sender` | Anyone could call it and trade the profit stored in the contract | Only the Aave pool can call it |
| The slippage limit was computed inside the transaction, from the same reserves the swap used | It could never fail, not even at 0% after the price moved | A minimum profit, quoted before signing, checked over the whole route |
| The slippage value was not part of the signature | Whoever submitted the request could choose it | EIP-712 signature over every field, tied to the chain and the contract |
| Signatures never expired and signers could not be removed | An old signature stayed usable forever | Deadline, per-signer nonces and `removeSigner` |
| Any signer could withdraw the profit | The report says only the owner can | `withdraw` is owner only |

What it still trusts: the owner, who can withdraw everything, and the two DEX addresses set at deployment. A signed request is visible in the mempool, so someone can still trade ahead of it. They can only push the profit down to the signed minimum before the loan reverts.

## Tests

```bash
npm test            # 28 tests on mocks, no key needed
npm run coverage
npm run test:fork   # 3 tests against the real Aave V3, DAI and WETH
```

The fork commands need an Ethereum archive RPC, such as a free [Alchemy](https://www.alchemy.com/) key. Copy `.env.example` to `.env` and fill in `MAINNET_RPC_URL`.

## Run the web app

You need the MetaMask extension and three terminals.

```bash
npm run node                                # 1. local blockchain (or npm run node:fork)
npm run setup                               # 2. deploy, open a price gap, configure the frontend
cd frontend && npm ci && npm start          # 3. http://localhost:3000
```

In MetaMask, add a network with RPC URL `http://127.0.0.1:8545` and chain ID `31337`. Then import the first account that `npm run node` prints: it owns the contracts. Those keys are public, so never send real funds to them.

Enter an amount, click **Generate Signature**, then **Execute Flash Loan**. Each trade narrows the price gap; `npm run gap` opens it again.

| Problem | Solution |
|---|---|
| "Contracts not found on this network" | Run `npm run setup` again and restart the frontend. The node forgets everything when it stops |
| MetaMask reports a wrong nonce | Settings > Advanced > Clear activity tab data |
| "No profitable arbitrage" | Run `npm run gap`, or try a smaller amount |

## Authors

Made for the Blockchain course at INSA Lyon by Ana Luisa Girio Berlingieri, Pedro Cecchini Said and Leonardo Luiz Gambalonga Alves de Oliveira. The [project report](docs/report.pdf) describes the first version, before the changes listed under Security.

[MIT License](LICENSE)
