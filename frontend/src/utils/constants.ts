import { ethers } from 'ethers';

// Written to .env.local by scripts/setup.js. The token defaults are the mainnet addresses.
export const FLASH_LOAN_ADDRESS = process.env.REACT_APP_FLASH_LOAN_ADDRESS || ethers.ZeroAddress;
export const DAI_ADDRESS =
  process.env.REACT_APP_DAI_ADDRESS || '0x6B175474E89094C44Da98b954EedeAC495271d0F';
export const WETH_ADDRESS =
  process.env.REACT_APP_WETH_ADDRESS || '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';

export const tokenSymbol = (address: string) =>
  address === DAI_ADDRESS ? 'DAI' : address === WETH_ADDRESS ? 'WETH' : 'TOKEN';

// Slippage presets, in basis points
export const SLIPPAGE_PRESETS = [
  { label: '0.5%', value: 50 },
  { label: '1%', value: 100 },
  { label: '2%', value: 200 },
  { label: '5%', value: 500 },
];

// Aave V3 flash loan premium (0.05%)
export const AAVE_FLASH_LOAN_FEE_BPS = 5;

// How long a signed request stays valid
export const REQUEST_TTL_SECONDS = 10 * 60;
