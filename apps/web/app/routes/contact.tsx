import { ContactForm } from '~/components/sections/ContactForm/ContactForm';
import { PageShell } from '~/components/ui/PageShell/PageShell';
import { contactPage } from '~/content/about';
import { pageMeta, site } from '~/content/site';
import styles from './text-page.module.css';

export const meta = () => pageMeta(contactPage.title, contactPage.description);

export default function Contact() {
  return (
    <>
      <PageShell>
        <section className={styles.section}>
          <h1 className={styles.title}>{contactPage.heading}</h1>
          {contactPage.paragraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
          <p>
            You can also reach us directly at <strong>{site.contactEmail}</strong>.
          </p>
        </section>
      </PageShell>
      <ContactForm />
    </>
  );
}
