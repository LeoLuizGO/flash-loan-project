import { useState, useCallback } from 'react';
import { ethers } from 'ethers';
import { SignedRequest, Transaction } from '../types';
import { FLASH_LOAN_ADDRESS, REQUEST_TTL_SECONDS } from '../utils/constants';
import { applySlippage } from '../utils/amm';
import { describeError } from '../utils/errors';

const REQUEST_TYPES = {
  FlashLoanRequest: [
    { name: 'token', type: 'address' },
    { name: 'amount', type: 'uint256' },
    { name: 'minProfit', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
};

export function useFlashLoan(flashLoanContract: ethers.Contract | null, signer: ethers.Signer | null) {
  const [signed, setSigned] = useState<SignedRequest | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  /** Quotes the arbitrage on-chain and signs it with a minimum profit (EIP-712). */
  const signRequest = useCallback(
    async (token: string, amount: string, slippageBps: number): Promise<boolean> => {
      if (!flashLoanContract || !signer?.provider) {
        setError('Wallet not connected');
        return false;
      }
      setIsLoading(true);
      setError('');
      setSigned(null);

      try {
        const amountWei = ethers.parseEther(amount);
        const [amountOut, debt]: [bigint, bigint] = await flashLoanContract.previewArbitrage(token, amountWei);
        const expectedProfit = amountOut - debt;
        if (expectedProfit <= BigInt(0)) {
          setError('No profitable arbitrage for this amount at the current prices.');
          return false;
        }

        const { chainId } = await signer.provider.getNetwork();
        const block = await signer.provider.getBlock('latest');
        const request = {
          token,
          amount: amountWei,
          minProfit: applySlippage(expectedProfit, slippageBps),
          nonce: BigInt(ethers.hexlify(ethers.randomBytes(8))),
          deadline: BigInt((block?.timestamp ?? Math.floor(Date.now() / 1000)) + REQUEST_TTL_SECONDS),
        };
        const signature = await signer.signTypedData(
          { name: 'FlashLoanAMM', version: '1', chainId, verifyingContract: FLASH_LOAN_ADDRESS },
          REQUEST_TYPES,
          request
        );
        setSigned({ request, signature });
        return true;
      } catch (err) {
        console.error('Error signing request:', err);
        setError(describeError(err, flashLoanContract));
        return false;
      } finally {
        setIsLoading(false);
      }
    },
    [flashLoanContract, signer]
  );

  const executeFlashLoan = useCallback(async (): Promise<boolean> => {
    if (!flashLoanContract || !signed) {
      setError('Generate a signature first');
      return false;
    }
    setIsLoading(true);
    setError('');

    const { request, signature } = signed;
    const id = Date.now();
    const update = (changes: Partial<Transaction>) =>
      setTransactions((prev) => prev.map((t) => (t.timestamp === id ? { ...t, ...changes } : t)));

    setTransactions((prev) => [
      {
        hash: '',
        type: 'flash_loan',
        token: request.token,
        amount: ethers.formatEther(request.amount),
        status: 'pending',
        timestamp: id,
      },
      ...prev,
    ]);

    try {
      const tx = await flashLoanContract.requestFlashLoan(request, signature);
      update({ hash: tx.hash });
      const receipt = await tx.wait();

      const event = receipt.logs
        .map((log: ethers.Log) => flashLoanContract.interface.parseLog(log))
        .find((parsed: ethers.LogDescription | null) => parsed?.name === 'FlashLoanExecuted');
      update({ status: 'success', profit: ethers.formatEther(event?.args.profit ?? 0) });
      return true;
    } catch (err) {
      console.error('Error executing flash loan:', err);
      update({ status: 'failed' });
      setError(describeError(err, flashLoanContract));
      return false;
    } finally {
      setSigned(null);
      setIsLoading(false);
    }
  }, [flashLoanContract, signed]);

  const clearSignature = useCallback(() => setSigned(null), []);
  const clearError = useCallback(() => setError(''), []);
  const resetData = useCallback(() => {
    setSigned(null);
    setError('');
    setTransactions([]);
  }, []);

  return {
    signed,
    isLoading,
    error,
    transactions,
    signRequest,
    executeFlashLoan,
    clearSignature,
    clearError,
    resetData,
  };
}
