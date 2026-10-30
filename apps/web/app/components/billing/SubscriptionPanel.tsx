import { PLAN_NAMES, type BillingSummary } from '@narua/shared';
import { useState } from 'react';
import { useRenderLog } from '~/lib/useRenderLog';
import { PlanDetails } from '~/components/billing/PlanCard';
import { TrialBanner } from '~/components/billing/TrialBanner';
import styles from './SubscriptionPanel.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function money(cents: number, currency: string | null) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: (currency ?? 'usd').toUpperCase(),
  }).format(cents / 100);
}

/** Everything about the subscription in one short line, for the collapsed panel. */
export function subscriptionSummaryLine(summary: BillingSummary): string {
  if (summary.freeTrial) {
    return `Free trial · Pro access · expires ${dateTimeFormat.format(new Date(summary.freeTrial.endsAt))}`;
  }
  const parts: string[] = [PLAN_NAMES[summary.plan]];
  if (summary.interval) parts.push(summary.interval === 'year' ? 'Yearly' : 'Monthly');
  if (summary.amountCents !== null) {
    parts.push(`${money(summary.amountCents, summary.currency)}/${summary.interval ?? 'month'}`);
  }
  if (summary.currentPeriodEnd) {
    parts.push(
      `${summary.cancelAtPeriodEnd ? 'ends' : 'renews'} ${dateFormat.format(new Date(summary.currentPeriodEnd))}`,
    );
  }
  if (summary.paymentFailed) parts.push('payment failed');
  return parts.join(' · ');
}

/**
 * The first thing on the dashboard for users with a plan or trial. Collapsed by default (one small
 * line), except for free-trial users, whose panel starts expanded because it asks them whether to
 * continue. Click the header to open or close it.
 */
export function SubscriptionPanel({
  summary,
  onChanged,
}: {
  summary: BillingSummary;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(Boolean(summary.freeTrial));
  useRenderLog('SubscriptionPanel.tsx', { open, status: summary.status, plan: summary.plan });

  return (
    <section className={styles.panel} aria-label="Subscription">
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls="subscription-body"
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.title}>Subscription</span>
        {!open && <span className={styles.summary}>{subscriptionSummaryLine(summary)}</span>}
        <svg
          className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`}
          viewBox="0 0 12 12"
          aria-hidden="true"
        >
          <path d="M2 4.5 6 8.5l4-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>

      {open && (
        <div id="subscription-body" className={styles.body}>
          {summary.freeTrial ? (
            <TrialBanner summary={summary} onChanged={onChanged} />
          ) : (
            <PlanDetails summary={summary} />
          )}
        </div>
      )}
    </section>
  );
}
