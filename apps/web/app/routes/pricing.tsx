import { PricingTable } from '~/components/sections/PricingTable/PricingTable';
import { Container } from '~/components/ui/Container/Container';
import { SectionHeading } from '~/components/ui/SectionHeading/SectionHeading';
import { pageMeta } from '~/content/site';

export const meta = () =>
  pageMeta('Pricing', 'Simple, transparent pricing for teams of all sizes.');

export default function Pricing() {
  return (
    <>
      <Container>
        <div style={{ paddingTop: 'var(--space-16)' }}>
          <SectionHeading as="h1" title="Pricing" subtitle="Start free, upgrade as you grow." />
        </div>
      </Container>
      <PricingTable showHeading={false} />
    </>
  );
}
