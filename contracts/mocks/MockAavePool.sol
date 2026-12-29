// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IFlashLoanSimpleReceiver} from "@aave/core-v3/contracts/flashloan/interfaces/IFlashLoanSimpleReceiver.sol";

/**
 * @dev Stand-in for Aave V3 in tests and in the local demo. It acts as pool and as addresses provider.
 *      Like the real pool, it lets any caller name any contract as the loan receiver.
 */
contract MockAavePool {
    using SafeERC20 for IERC20;

    uint128 public constant FLASHLOAN_PREMIUM_TOTAL = 5; // 0.05%

    function getPool() external view returns (address) {
        return address(this);
    }

    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16) external {
        uint256 premium = (amount * FLASHLOAN_PREMIUM_TOTAL + 5_000) / 10_000;
        IERC20(asset).safeTransfer(receiver, amount);
        require(
            IFlashLoanSimpleReceiver(receiver).executeOperation(asset, amount, premium, msg.sender, params),
            "INVALID_FLASHLOAN_EXECUTOR_RETURN"
        );
        IERC20(asset).safeTransferFrom(receiver, address(this), amount + premium);
    }
}
