import React, { useState } from 'react';
import { DAI_ADDRESS, WETH_ADDRESS, SLIPPAGE_PRESETS, tokenSymbol } from '../utils/constants';
import { formatTokenAmount } from '../utils/formatters';
import { FlashLoanFormValues, SignedRequest } from '../types';

interface FlashLoanFormProps {
  values: FlashLoanFormValues;
  onChange: (values: FlashLoanFormValues) => void;
  onSign: () => void;
  onExecute: () => void;
  signed: SignedRequest | null;
  isLoading: boolean;
}

export const FlashLoanForm: React.FC<FlashLoanFormProps> = ({
  values,
  onChange,
  onSign,
  onExecute,
  signed,
  isLoading,
}) => {
  const { token, amount, slippageBps } = values;
  const [customSlippage, setCustomSlippage] = useState('');
  const symbol = tokenSymbol(token);

  const handleSlippagePreset = (value: number) => {
    setCustomSlippage('');
    onChange({ ...values, slippageBps: value });
  };

  const handleCustomSlippage = (value: string) => {
    setCustomSlippage(value);
    const parsed = parseFloat(value);
    if (!isNaN(parsed) && parsed > 0 && parsed <= 50) {
      onChange({ ...values, slippageBps: Math.round(parsed * 100) });
    }
  };

  return (
    <div className="loan-form card">
      <h2>Flash Loan Configuration</h2>

      <div className="form-group">
        <label>Token</label>
        <select
          className="token-select"
          value={token}
          onChange={(e) => onChange({ ...values, token: e.target.value })}
          disabled={isLoading}
        >
          <option value={DAI_ADDRESS}>DAI (Stablecoin)</option>
          <option value={WETH_ADDRESS}>WETH (Wrapped Ether)</option>
        </select>
      </div>

      <div className="form-group">
        <label>Loan Amount ({symbol})</label>
        <input
          type="number"
          className="amount-input"
          value={amount}
          onChange={(e) => onChange({ ...values, amount: e.target.value })}
          placeholder={`e.g., 1000 ${symbol}`}
          min="0"
          step="0.01"
          disabled={isLoading}
        />
      </div>

      <div className="form-group">
        <label>Max Slippage</label>
        <div className="slippage-presets">
          {SLIPPAGE_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              className={`slippage-preset ${slippageBps === preset.value && !customSlippage ? 'active' : ''}`}
              onClick={() => handleSlippagePreset(preset.value)}
              disabled={isLoading}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <input
          type="number"
          className="slippage-input"
          value={customSlippage}
          onChange={(e) => handleCustomSlippage(e.target.value)}
          placeholder="Custom slippage %"
          min="0.1"
          max="50"
          step="0.1"
          style={{ marginTop: '0.5rem' }}
          disabled={isLoading}
        />
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
          You sign a minimum profit {(slippageBps / 100).toFixed(2)}% below the quote. Less than that reverts.
        </div>
      </div>

      <div className="button-group">
        <button
          type="button"
          className="sign-button"
          onClick={onSign}
          disabled={isLoading || !(parseFloat(amount) > 0)}
        >
          {isLoading ? (
            <>
              <span className="spinner" />
              Signing...
            </>
          ) : (
            <>
              <SignIcon />
              Generate Signature
            </>
          )}
        </button>

        <button
          type="button"
          className="execute-button"
          onClick={onExecute}
          disabled={isLoading || !signed}
        >
          {isLoading ? (
            <>
              <span className="spinner" />
              Executing...
            </>
          ) : (
            <>
              <FlashIcon />
              Execute Flash Loan
            </>
          )}
        </button>
      </div>

      {signed && (
        <div className="signature-display">
          <h4>Signed request (EIP-712)</h4>
          <p className="signature-text">
            Minimum profit: {formatTokenAmount(signed.request.minProfit)} {symbol}
            <br />
            Nonce: {signed.request.nonce.toString()}
            <br />
            Signature: {signed.signature.slice(0, 22)}...{signed.signature.slice(-20)}
          </p>
        </div>
      )}
    </div>
  );
};

const SignIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M12 19l7-7 3 3-7 7-3-3z" />
    <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
    <path d="M2 2l7.586 7.586" />
    <circle cx="11" cy="11" r="2" />
  </svg>
);

const FlashIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

export default FlashLoanForm;
