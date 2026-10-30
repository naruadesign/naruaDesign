import type { BillingSummary } from '@narua/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { SubscriptionPanel, subscriptionSummaryLine } from './SubscriptionPanel';

afterEach(cleanup);

const base: BillingSummary = {
  plan: 'starter',
  interval: null,
  status: null,
  hasAccess: true,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  paymentFailed: false,
  trialEndsAt: null,
  freeTrial: null,
  trialUsed: false,
  deactivateAt: null,
  trialEligible: false,
  billingEnabled: true,
  amountCents: null,
  currency: null,
  paidSoFar: false,
};
const paid: BillingSummary = {
  ...base,
  plan: 'pro',
  interval: 'month',
  status: 'active',
  currentPeriodEnd: '2026-11-16T12:00:00.000Z',
  amountCents: 190000,
  currency: 'usd',
  paidSoFar: true,
};
const trial: BillingSummary = {
  ...base,
  plan: 'pro',
  status: 'free_trial',
  currentPeriodEnd: '2026-10-23T12:00:00.000Z',
  freeTrial: { startedAt: '2026-10-16T12:00:00.000Z', endsAt: '2026-10-23T12:00:00.000Z' },
};

const renderPanel = (summary: BillingSummary) =>
  render(
    <MemoryRouter>
      <SubscriptionPanel summary={summary} onChanged={() => undefined} />
    </MemoryRouter>,
  );

describe('subscriptionSummaryLine', () => {
  it('summarises a paid plan on one line', () => {
    const line = subscriptionSummaryLine(paid);
    expect(line).toContain('Pro · Monthly · $1,900.00/month · renews');
    expect(subscriptionSummaryLine({ ...paid, cancelAtPeriodEnd: true })).toContain(' · ends ');
    expect(subscriptionSummaryLine({ ...paid, paymentFailed: true })).toMatch(/payment failed$/);
  });

  it('summarises the free trial with its expiry', () => {
    expect(subscriptionSummaryLine(trial)).toMatch(/^Free trial · Pro access · expires /);
  });
});

describe('SubscriptionPanel', () => {
  it('starts collapsed for paying users, as one summary line, and opens on click', () => {
    renderPanel(paid);
    const toggle = screen.getByRole('button', { name: /Subscription/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Manage billing' })).toBeNull();
    expect(toggle).toHaveTextContent('Pro · Monthly · $1,900.00/month · renews');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Manage billing' })).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('starts expanded for free-trial users (they are asked whether to continue)', () => {
    renderPanel(trial);
    const toggle = screen.getByRole('button', { name: /Subscription/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Continue subscription?')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.queryByText('Continue subscription?')).toBeNull();
    expect(toggle).toHaveTextContent('Free trial · Pro access · expires');
  });
});
