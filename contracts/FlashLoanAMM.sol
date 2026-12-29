// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FlashLoanSimpleReceiverBase} from "@aave/core-v3/contracts/flashloan/base/FlashLoanSimpleReceiverBase.sol";
import {IPoolAddressesProvider} from "@aave/core-v3/contracts/interfaces/IPoolAddressesProvider.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {DexAMM} from "./DexAMM.sol";

/**
 * @title FlashLoanAMM
 * @notice Borrows DAI or WETH from Aave V3, trades the price gap between two DexAMM pools and
 *         repays the loan in the same transaction. The profit stays here until the owner withdraws it.
 * @dev A loan only runs with an EIP-712 request signed by an authorized signer. Anyone may submit
 *      the signed request, but nobody can change it: every parameter is covered by the signature.
 */
contract FlashLoanAMM is FlashLoanSimpleReceiverBase, EIP712, Ownable {
    using SafeERC20 for IERC20;

    struct FlashLoanRequest {
        address token;
        uint256 amount;
        uint256 minProfit;
        uint256 nonce;
        uint256 deadline;
    }

    bytes32 public constant REQUEST_TYPEHASH = keccak256(
        "FlashLoanRequest(address token,uint256 amount,uint256 minProfit,uint256 nonce,uint256 deadline)"
    );
    uint256 private constant BPS = 10_000;

    DexAMM public immutable dexA;
    DexAMM public immutable dexB;
    IERC20 public immutable dai;
    IERC20 public immutable weth;

    mapping(address account => bool) public authorizedSigners;
    mapping(address signer => mapping(uint256 nonce => bool)) public usedNonces;

    event SignerAdded(address indexed signer);
    event SignerRemoved(address indexed signer);
    event FlashLoanExecuted(
        address indexed token, uint256 amount, uint256 profit, address indexed signer, address indexed submitter
    );
    event Withdrawn(address indexed token, uint256 amount);

    error DexTokenMismatch();
    error UnsupportedToken(address token);
    error RequestExpired(uint256 deadline);
    error UnauthorizedSigner(address signer);
    error NonceAlreadyUsed(address signer, uint256 nonce);
    error CallerNotPool(address caller);
    error UnexpectedInitiator(address initiator);
    error ProfitTooLow(uint256 amountOut, uint256 required);

    constructor(address addressesProvider, address _dexA, address _dexB)
        FlashLoanSimpleReceiverBase(IPoolAddressesProvider(addressesProvider))
        EIP712("FlashLoanAMM", "1")
        Ownable(msg.sender)
    {
        dexA = DexAMM(_dexA);
        dexB = DexAMM(_dexB);
        dai = dexA.dai();
        weth = dexA.weth();
        if (dexB.dai() != dai || dexB.weth() != weth) revert DexTokenMismatch();

        authorizedSigners[msg.sender] = true;
        emit SignerAdded(msg.sender);
    }

    // ----------------------------------------------------------------- entry point

    /// @notice Runs the arbitrage described in `request` if `signature` comes from an authorized signer.
    function requestFlashLoan(FlashLoanRequest calldata request, bytes calldata signature) external {
        if (request.token != address(dai) && request.token != address(weth)) revert UnsupportedToken(request.token);
        if (block.timestamp > request.deadline) revert RequestExpired(request.deadline);

        address signer = ECDSA.recover(hashRequest(request), signature);
        if (!authorizedSigners[signer]) revert UnauthorizedSigner(signer);
        if (usedNonces[signer][request.nonce]) revert NonceAlreadyUsed(signer, request.nonce);
        usedNonces[signer][request.nonce] = true;

        IERC20 token = IERC20(request.token);
        uint256 balanceBefore = token.balanceOf(address(this));

        POOL.flashLoanSimple(address(this), request.token, request.amount, abi.encode(request.minProfit), 0);

        uint256 profit = token.balanceOf(address(this)) - balanceBefore;
        emit FlashLoanExecuted(request.token, request.amount, profit, signer, msg.sender);
    }

    /**
     * @notice Aave callback: receives the loan, trades both pools and approves the repayment.
     * @dev Both checks are required. Without the first, anyone could call this function directly and
     *      trade the stored profit. Without the second, anyone could ask the pool for a loan naming
     *      this contract as receiver, which skips the signature check in requestFlashLoan.
     */
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        if (msg.sender != address(POOL)) revert CallerNotPool(msg.sender);
        if (initiator != address(this)) revert UnexpectedInitiator(initiator);

        uint256 debt = amount + premium;
        uint256 required = debt + abi.decode(params, (uint256));

        // One check over the whole route. A per-swap minimum computed here would read the same
        // reserves the swap uses, so it could never fail.
        uint256 amountOut = _trade(asset, amount);
        if (amountOut < required) revert ProfitTooLow(amountOut, required);

        IERC20(asset).forceApprove(address(POOL), debt);
        return true;
    }

    // ----------------------------------------------------------------- views

    /**
     * @notice Result of borrowing `amount` of `token` right now.
     * @dev Used off-chain to pick `minProfit` before signing.
     * @return amountOut token amount after both swaps
     * @return debt loan plus Aave premium
     */
    function previewArbitrage(address token, uint256 amount) external view returns (uint256 amountOut, uint256 debt) {
        (DexAMM first, DexAMM second) = _route(token);
        amountOut = token == address(dai)
            ? second.quoteSellWETH(first.quoteBuyWETH(amount))
            : second.quoteBuyWETH(first.quoteSellWETH(amount));

        // Same half-up rounding as Aave's PercentageMath.percentMul
        debt = amount + (amount * POOL.FLASHLOAN_PREMIUM_TOTAL() + BPS / 2) / BPS;
    }

    /// @notice EIP-712 digest that an authorized signer must sign.
    function hashRequest(FlashLoanRequest calldata request) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    REQUEST_TYPEHASH,
                    request.token,
                    request.amount,
                    request.minProfit,
                    request.nonce,
                    request.deadline
                )
            )
        );
    }

    // ----------------------------------------------------------------- owner

    function addSigner(address signer) external onlyOwner {
        authorizedSigners[signer] = true;
        emit SignerAdded(signer);
    }

    function removeSigner(address signer) external onlyOwner {
        authorizedSigners[signer] = false;
        emit SignerRemoved(signer);
    }

    /// @notice Sends the full balance of `token` to the owner.
    function withdraw(address token) external onlyOwner {
        uint256 amount = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransfer(msg.sender, amount);
        emit Withdrawn(token, amount);
    }

    // ----------------------------------------------------------------- internals

    /**
     * @dev Picks the pool for each leg. getPrice() is WETH per DAI, so WETH is cheaper where the
     *      price is higher: a DAI loan buys there first, a WETH loan sells at the other pool first.
     */
    function _route(address token) private view returns (DexAMM first, DexAMM second) {
        bool wethCheaperOnA = dexA.getPrice() > dexB.getPrice();

        if (token == address(dai)) return wethCheaperOnA ? (dexA, dexB) : (dexB, dexA);
        if (token == address(weth)) return wethCheaperOnA ? (dexB, dexA) : (dexA, dexB);
        revert UnsupportedToken(token);
    }

    /// @dev token -> other token -> token, one swap on each pool.
    function _trade(address token, uint256 amount) private returns (uint256) {
        (DexAMM first, DexAMM second) = _route(token);
        address other = token == address(dai) ? address(weth) : address(dai);
        return _swap(second, other, _swap(first, token, amount));
    }

    function _swap(DexAMM dex, address tokenIn, uint256 amountIn) private returns (uint256) {
        IERC20(tokenIn).forceApprove(address(dex), amountIn);
        return tokenIn == address(dai) ? dex.buyWETH(amountIn, 0) : dex.sellWETH(amountIn, 0);
    }
}
