import { useState, type CSSProperties } from 'react';
import { YEARLY_DISCOUNT, yearlyPrice, type BillingInterval } from '@narua/shared';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Container } from '~/components/ui/Container/Container';
import { Icon } from '~/components/ui/Icon/Icon';
import { SectionHeading } from '~/components/ui/SectionHeading/SectionHeading';
import { pricingTiers, type PricingTier } from '~/content/pricing';
import { subscribeHref } from '~/lib/billing';
import { formatPrice } from '~/lib/format';
import { GLASS, glassVars } from '~/styles/palette';
import styles from './PricingTable.module.css';

function TierCard({ tier, interval }: { tier: PricingTier; interval: BillingInterval }) {
  const free = tier.monthlyPrice === 0;
  const price = interval === 'year' ? yearlyPrice(tier.monthlyPrice) : tier.monthlyPrice;

  return (
    <div className={`${styles.card} ${tier.highlighted ? styles.highlighted : ''}`}>
      {tier.highlighted && <span className={styles.badge}>Most popular</span>}
      <div className={styles.header}>
        <h3 className={styles.name}>{tier.name}</h3>
        <div className={styles.priceRow}>
          <span className={styles.price}>{free ? 'Free' : formatPrice(price)}</span>
          {!free && <span className={styles.period}>/{interval}</span>}
        </div>
        <p className={styles.description}>{tier.description}</p>
      </div>

      <ul className={styles.features}>
        {tier.features.map((feature) => (
          <li key={feature}>
            <Icon name="tick" className={styles.tick} />
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      <ButtonLink
        href={free || tier.id === 'starter' ? tier.href : subscribeHref(tier.id, interval)}
        size="md"
        fullWidth
        className={styles.cta}
      >
        {tier.cta}
      </ButtonLink>
    </div>
  );
}

export function PricingTable({ showHeading = true }: { showHeading?: boolean }) {
  const [interval, setInterval] = useState<BillingInterval>('month');

  return (
    // The Pro card, pricing buttons and billing toggle use the "rosewood" gradient from the
    // hero palette (styles/palette.ts); these CSS variables make it available to the styles.
    <section
      id="pricing"
      className={styles.section}
      style={glassVars(GLASS.rosewood) as CSSProperties}
    >
      <Container>
        {showHeading && (
          <SectionHeading
            title="Simple, transparent pricing"
            subtitle="Start free, upgrade as you grow. No hidden fees."
          />
        )}

        <div className={styles.toggle} role="group" aria-label="Billing period">
          {(['month', 'year'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={interval === value}
              className={interval === value ? styles.toggleActive : ''}
              onClick={() => setInterval(value)}
            >
              {value === 'month' ? 'Monthly' : `Yearly · save ${YEARLY_DISCOUNT * 100}%`}
            </button>
          ))}
        </div>

        <div className={styles.grid}>
          {pricingTiers.map((tier) => (
            <TierCard key={tier.id} tier={tier} interval={interval} />
          ))}
        </div>
      </Container>
    </section>
  );
}
