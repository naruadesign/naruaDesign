import { Link } from 'react-router';
import { Container } from '~/components/ui/Container/Container';
import { footerLinks } from '~/content/navigation';
import { site } from '~/content/site';
import styles from './Footer.module.css';

export function Footer() {
  return (
    <footer className={styles.footer}>
      <Container>
        <div className={styles.inner}>
          <div className={styles.brand}>
            <img src={site.icon} alt="" className={styles.icon} />
            <span>
              © {new Date().getFullYear()} {site.name}. All rights reserved.
            </span>
          </div>
          <nav className={styles.nav} aria-label="Footer">
            {footerLinks.map((link) => (
              <Link key={link.href} to={link.href} className={styles.link}>
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
      </Container>
    </footer>
  );
}
