import React from 'react';
import { AMMInfo, FlashLoanFormValues } from '../types';
import { tokenSymbol, DAI_ADDRESS } from '../utils/constants';
import { applySlippage, quoteArbitrage } from '../utils/amm';
import { formatTokenAmount, formatPercentage, parseTokenAmount } from '../utils/formatters';

interface ProfitCalculatorProps {
  ammInfo: AMMInfo | null;
  values: FlashLoanFormValues;
}

export const ProfitCalculator: React.FC<ProfitCalculatorProps> = ({ ammInfo, values }) => {
  const amount = parseTokenAmount(values.amount);

  if (!ammInfo || amount <= BigInt(0)) {
    return (
      <div className="profit-calculator card">
        <h3>Profit Estimation</h3>
        <div className="empty-state">
          <p style={{ color: 'var(--text-muted)' }}>Enter a loan amount to see profit estimation</p>
        </div>
      </div>
    );
  }

  const symbol = tokenSymbol(values.token);
  const other = values.token === DAI_ADDRESS ? 'WETH' : 'DAI';
  const quote = quoteArbitrage(ammInfo, values.token, amount);
  const isProfitable = quote.profit > BigInt(0);
  const percentage = (Number(quote.profit) / Number(amount)) * 100;

  const rows: [string, bigint, string][] = [
    ['Flash Loan Amount', amount, symbol],
    ['Aave Flash Loan Fee (0.05%)', quote.fee, symbol],
    [`Step 1: ${symbol} → ${other} (${quote.first.name})`, quote.middle, other],
    [`Step 2: ${other} → ${symbol} (${quote.second.name})`, quote.amountOut, symbol],
    ['Total Debt (Loan + Fee)', quote.debt, symbol],
  ];
  if (isProfitable) {
    const tolerance = formatPercentage(values.slippageBps / 100);
    rows.push([`Minimum profit to sign (${tolerance} tolerance)`, applySlippage(quote.profit, values.slippageBps), symbol]);
  }

  return (
    <div className="profit-calculator card">
      <h3>Profit Estimation</h3>

      <div className="profit-breakdown">
        {rows.map(([label, value, unit]) => (
          <div className="profit-row" key={label}>
            <span className="profit-label">{label}</span>
            <span className="profit-value">
              {formatTokenAmount(value)} {unit}
            </span>
          </div>
        ))}

        <div className={`profit-row ${isProfitable ? 'highlight' : 'negative'}`}>
          <span className="profit-label">
            <strong>Estimated Profit</strong>
          </span>
          <span className={`profit-value ${isProfitable ? 'positive' : 'negative'}`}>
            {isProfitable ? '+' : ''}
            {formatTokenAmount(quote.profit)} {symbol}
            <br />
            <span style={{ fontSize: '0.75rem' }}>({formatPercentage(percentage)})</span>
          </span>
        </div>
      </div>

      {!isProfitable && (
        <div
          style={{
            marginTop: '1rem',
            padding: '0.75rem',
            background: 'rgba(239, 68, 68, 0.1)',
            borderRadius: '8px',
            fontSize: '0.875rem',
            color: 'var(--error)',
          }}
        >
          This arbitrage is not profitable with current prices. The transaction would revert.
        </div>
      )}
    </div>
  );
};

export default ProfitCalculator;
