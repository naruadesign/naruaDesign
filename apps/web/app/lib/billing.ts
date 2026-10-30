import type { BillingInterval, BillingSummary, PaidPlan } from '@narua/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';

const fetchSummary = () =>
  api.get<{ billing: BillingSummary }>('/billing/summary').then((r) => r.billing);

/** The signed-in user's plan. `reload` re-reads it (e.g. while waiting for Stripe). */
export function useBillingSummary() {
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(
    () =>
      fetchSummary()
        .then((s) => {
          setSummary(s);
          return s;
        })
        .catch((e: unknown) => {
          setError(e instanceof ApiError ? e.message : 'Could not load your plan.');
          return null;
        }),
    [],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { summary, error, reload };
}

/**
 * Sends the browser to the Stripe Payment Link for a plan. `replace` keeps the page we came
 * from in the history, so Back from Stripe returns there instead of to a spinner.
 */
export async function startCheckout(plan: PaidPlan, interval: BillingInterval) {
  const { url } = await api.post<{ url: string }>('/billing/checkout', { plan, interval });
  window.location.replace(url);
}

/** Sends the browser to Stripe's billing portal (card, plan change, cancel, invoices). */
export async function openBillingPortal() {
  const { url } = await api.post<{ url: string }>('/billing/portal');
  window.location.assign(url);
}

export function subscribeHref(plan: PaidPlan, interval: BillingInterval) {
  return `/subscribe?plan=${plan}&interval=${interval}`;
}
