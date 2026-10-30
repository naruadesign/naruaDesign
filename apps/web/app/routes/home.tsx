import { ContactForm } from '~/components/sections/ContactForm/ContactForm';
import { Features } from '~/components/sections/Features/Features';
import { Hero } from '~/components/sections/Hero/Hero';
import { HowItWorks } from '~/components/sections/HowItWorks/HowItWorks';
import { PricingTable } from '~/components/sections/PricingTable/PricingTable';
import { Container } from '~/components/ui/Container/Container';
import { SectionHeading } from '~/components/ui/SectionHeading/SectionHeading';
import { contactIntro, features, hero, howItWorks } from '~/content/home';
import { pageMeta } from '~/content/site';

export const meta = () => pageMeta('Home');

export default function Home() {
  return (
    <>
      <Hero {...hero} />
      <Features {...features} />
      <HowItWorks {...howItWorks} />
      <PricingTable />
      <Container size="sm">
        <div style={{ paddingTop: 'var(--space-20)' }}>
          <SectionHeading
            title={contactIntro.heading}
            subtitle={contactIntro.text}
            spacing="none"
          />
        </div>
      </Container>
      <ContactForm />
    </>
  );
}
