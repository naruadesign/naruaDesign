import type { CSSProperties } from 'react';
import { Container } from '~/components/ui/Container/Container';
import { Icon, type IconName } from '~/components/ui/Icon/Icon';
import { SectionHeading } from '~/components/ui/SectionHeading/SectionHeading';
import styles from './HowItWorks.module.css';

interface Step {
  number: string;
  color: string;
  title: string;
  description: string;
  icon: IconName;
}

interface HowItWorksProps {
  heading: string;
  subheading: string;
  steps: readonly Step[];
}

export function HowItWorks({ heading, subheading, steps }: HowItWorksProps) {
  return (
    <section id="how-it-works" className={styles.section}>
      <Container>
        <SectionHeading title={heading} subtitle={subheading} />
        <div className={styles.steps}>
          {steps.map((step) => (
            // Each step's color is passed in as a CSS variable and used by the stylesheet.
            <div
              key={step.number}
              className={styles.step}
              style={{ '--step-color': step.color } as CSSProperties}
            >
              <span className={styles.number}>{step.number}</span>
              <div className={styles.circle}>
                <Icon name={step.icon} size={32} strokeWidth={1.5} className={styles.icon} />
                <h3 className={styles.title}>{step.title}</h3>
                <p className={styles.description}>{step.description}</p>
              </div>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
