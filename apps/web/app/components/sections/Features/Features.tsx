import type { CSSProperties } from 'react';
import { Container } from '~/components/ui/Container/Container';
import { SectionHeading } from '~/components/ui/SectionHeading/SectionHeading';
import { glassTheme, glassVars } from '~/styles/palette';
import styles from './Features.module.css';

interface Feature {
  title: string;
  icon?: string;
  description: string;
}

interface FeaturesProps {
  heading: string;
  subheading: string;
  items: Feature[];
}

export function Features({ heading, subheading, items }: FeaturesProps) {
  return (
    <section id="features" className={styles.section}>
      <Container>
        <SectionHeading title={heading} subtitle={subheading} />
        <div className={styles.grid}>
          {items.map((feature, index) => {
            // Each card gets its own gradient from the hero palette (see styles/palette.ts).
            const style = glassVars(glassTheme(index)) as CSSProperties;
            return (
              <div key={feature.title} className={styles.card} style={style}>
                <h3 className={styles.title}>
                  {feature.icon && <span aria-hidden="true">{feature.icon}</span>}
                  <span>{feature.title}</span>
                </h3>
                <p className={styles.description}>{feature.description}</p>
              </div>
            );
          })}
        </div>
      </Container>
    </section>
  );
}
