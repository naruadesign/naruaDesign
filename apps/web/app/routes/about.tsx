import { PageShell } from '~/components/ui/PageShell/PageShell';
import { about } from '~/content/about';
import { pageMeta } from '~/content/site';
import styles from './text-page.module.css';

export const meta = () => pageMeta(about.title, about.description);

export default function About() {
  return (
    <PageShell>
      <h1 className={styles.title}>{about.title}</h1>
      {about.sections.map((section) => (
        <section key={section.heading} className={styles.section}>
          <h2>{section.heading}</h2>
          {section.paragraphs?.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {section.values?.map((value) => (
            <p key={value.name}>
              <strong>{value.name}</strong> {value.text}
            </p>
          ))}
        </section>
      ))}
    </PageShell>
  );
}
