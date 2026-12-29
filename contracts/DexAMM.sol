// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title DexAMM
 * @notice Minimal DAI/WETH constant product (x * y = k) exchange with a 0.3% fee.
 * @dev Two instances with different reserves give FlashLoanAMM a price gap to trade.
 *      Reserves are tracked in storage, so tokens sent straight to the contract do not move the price.
 */
contract DexAMM is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 private constant FEE_NUMERATOR = 997;
    uint256 private constant FEE_DENOMINATOR = 1000;

    IERC20 public immutable dai;
    IERC20 public immutable weth;

    uint256 public daiBalance;
    uint256 public wethBalance;

    event LiquidityAdded(uint256 daiAmount, uint256 wethAmount);
    event Swap(address indexed trader, address indexed tokenIn, uint256 amountIn, uint256 amountOut);

    error ZeroAmount();
    error NoLiquidity();
    error SlippageTooHigh(uint256 amountOut, uint256 minAmountOut);

    constructor(address _dai, address _weth) Ownable(msg.sender) {
        dai = IERC20(_dai);
        weth = IERC20(_weth);
    }

    function addLiquidity(uint256 daiAmount, uint256 wethAmount) external onlyOwner nonReentrant {
        if (daiAmount == 0 || wethAmount == 0) revert ZeroAmount();

        daiBalance += daiAmount;
        wethBalance += wethAmount;

        dai.safeTransferFrom(msg.sender, address(this), daiAmount);
        weth.safeTransferFrom(msg.sender, address(this), wethAmount);

        emit LiquidityAdded(daiAmount, wethAmount);
    }

    /// @notice Swaps DAI for WETH. Reverts if the output is below `minWethOut`.
    function buyWETH(uint256 daiIn, uint256 minWethOut) external nonReentrant returns (uint256 wethOut) {
        wethOut = quoteBuyWETH(daiIn);
        if (wethOut < minWethOut) revert SlippageTooHigh(wethOut, minWethOut);

        daiBalance += daiIn;
        wethBalance -= wethOut;

        dai.safeTransferFrom(msg.sender, address(this), daiIn);
        weth.safeTransfer(msg.sender, wethOut);

        emit Swap(msg.sender, address(dai), daiIn, wethOut);
    }

    /// @notice Swaps WETH for DAI. Reverts if the output is below `minDaiOut`.
    function sellWETH(uint256 wethIn, uint256 minDaiOut) external nonReentrant returns (uint256 daiOut) {
        daiOut = quoteSellWETH(wethIn);
        if (daiOut < minDaiOut) revert SlippageTooHigh(daiOut, minDaiOut);

        wethBalance += wethIn;
        daiBalance -= daiOut;

        weth.safeTransferFrom(msg.sender, address(this), wethIn);
        dai.safeTransfer(msg.sender, daiOut);

        emit Swap(msg.sender, address(weth), wethIn, daiOut);
    }

    /// @notice WETH received for `daiIn` at the current reserves, fee included.
    function quoteBuyWETH(uint256 daiIn) public view returns (uint256) {
        return _amountOut(daiIn, daiBalance, wethBalance);
    }

    /// @notice DAI received for `wethIn` at the current reserves, fee included.
    function quoteSellWETH(uint256 wethIn) public view returns (uint256) {
        return _amountOut(wethIn, wethBalance, daiBalance);
    }

    /// @notice Spot price: WETH per 1 DAI, scaled by 1e18. A higher price means cheaper WETH.
    function getPrice() external view returns (uint256) {
        if (daiBalance == 0) revert NoLiquidity();
        return (wethBalance * 1e18) / daiBalance;
    }

    function getDAIBalance() external view returns (uint256) {
        return daiBalance;
    }

    function getWETHBalance() external view returns (uint256) {
        return wethBalance;
    }

    function _amountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) private pure returns (uint256) {
        if (amountIn == 0) revert ZeroAmount();
        if (reserveIn == 0 || reserveOut == 0) revert NoLiquidity();

        uint256 amountInWithFee = (amountIn * FEE_NUMERATOR) / FEE_DENOMINATOR;
        return (reserveOut * amountInWithFee) / (reserveIn + amountInWithFee);
    }
}
