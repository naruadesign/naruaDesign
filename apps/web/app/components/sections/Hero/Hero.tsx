import { Link } from 'react-router';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Container } from '~/components/ui/Container/Container';
import { site } from '~/content/site';
import type { CSSProperties } from 'react';
import { STRIPES } from '~/styles/palette';
import styles from './Hero.module.css';

/**
 * One smooth backdrop built from the whole palette: a left-to-right gradient of every stripe's
 * top color, faded over a left-to-right gradient of every stripe's bottom color. Each color sits
 * at the middle of the share of the width its stripe used to have, so the look is the same,
 * but there are no bands.
 */
const across = (side: 0 | 1) =>
  `linear-gradient(to right, ${STRIPES.map(
    (stripe, i) => `${stripe[side]} ${(((i + 0.5) / STRIPES.length) * 100).toFixed(2)}%`,
  ).join(', ')})`;
const backdropVars = { '--hero-top': across(0), '--hero-bottom': across(1) } as CSSProperties;

interface HeroProps {
  headline: string;
  subheadline: string;
  ctaPrimary: string;
  ctaPrimaryHref: string;
  ctaSecondary?: string;
  ctaSecondaryHref?: string;
}

export function Hero({
  headline,
  subheadline,
  ctaPrimary,
  ctaPrimaryHref,
  ctaSecondary,
  ctaSecondaryHref,
}: HeroProps) {
  return (
    <section className={styles.hero}>
      <div className={styles.gradient} aria-hidden="true" style={backdropVars} />
      <div className={styles.vignette} aria-hidden="true" />

      <Container className={styles.content}>
        <div className={styles.badges}>
          <div className={styles.pill}>
            Subscribe Now.{' '}
            <Link to="/#pricing" className={styles.pillLink}>
              Pause or Cancel Anytime <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
          <div className={styles.callCard}>
            <span className={styles.callIcon}>
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                width="24"
                height="24"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M1.5 4.5a3 3 0 0 1 3-3h1.372c.86 0 1.61.586 1.819 1.42l1.105 4.423a1.875 1.875 0 0 1-.694 1.955l-1.293.97c-.135.101-.164.249-.126.352a11.285 11.285 0 0 0 6.697 6.697c.103.038.25.009.352-.126l.97-1.293a1.875 1.875 0 0 1 1.955-.694l4.423 1.105c.834.209 1.42.959 1.42 1.82V19.5a3 3 0 0 1-3 3h-2.25C8.552 22.5 1.5 15.448 1.5 6.75V4.5Z"
                  clipRule="evenodd"
                />
              </svg>
            </span>
            <span className={styles.callText}>Book a 15-min intro call</span>
            <Link to="/#contact" className={styles.callButton}>
              Book a call
            </Link>
          </div>
        </div>

        <div className={styles.headlineRow}>
          <h1 className={styles.headline}>{headline}</h1>
          <img src={site.icon} alt={`${site.name} logo`} className={styles.headlineLogo} />
        </div>

        <p className={styles.subheadline}>{subheadline}</p>

        <div className={styles.ctas}>
          <ButtonLink href={ctaPrimaryHref} variant="dark" size="lg" className={styles.cta}>
            {ctaPrimary}
          </ButtonLink>
          {ctaSecondary && ctaSecondaryHref && (
            <ButtonLink href={ctaSecondaryHref} variant="glass" size="lg" className={styles.cta}>
              {ctaSecondary}
            </ButtonLink>
          )}
        </div>
      </Container>
    </section>
  );
}
