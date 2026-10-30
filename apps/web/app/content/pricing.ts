export interface PricingTier {
  id: 'starter' | 'pro' | 'enterprise';
  name: string;
  /** Monthly price in whole US dollars. The yearly price is calculated from this (10% off). */
  monthlyPrice: number;
  description: string;
  features: string[];
  cta: string;
  /** Free plan only. Paid plans always go to Stripe checkout for the chosen billing period. */
  href: string;
  highlighted: boolean;
}

export const pricingTiers: PricingTier[] = [
  {
    id: 'starter',
    name: 'Starter',
    monthlyPrice: 0,
    description: 'Try everything free for 7 days',
    features: [
      '7 days of full Pro access',
      'No credit card needed',
      'Send requests and follow progress',
      'Keep your tasks if you upgrade',
    ],
    cta: 'Start free trial',
    href: '/dashboard',
    highlighted: false,
  },
  {
    id: 'pro',
    name: 'Pro',
    monthlyPrice: 1900,
    description: 'For growing teams',
    features: [
      'One request at a time',
      'Up to 5 projects',
      'Avg. 48 hour delivery',
      'Up to 5 brands',
      'Up to 2 users',
      'Pause or cancel anytime',
    ],
    cta: 'Subscribe to Pro',
    href: '/contact',
    highlighted: true,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    monthlyPrice: 4900,
    description: 'For large organizations',
    features: [
      'Everything in Pro',
      'Unlimited projects',
      'Webflow development',
      'Dedicated account manager',
      'Unlimited stock photos',
    ],
    cta: 'Contact sales',
    href: '/contact',
    highlighted: false,
  },
];
