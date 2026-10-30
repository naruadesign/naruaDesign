import { AnalyticsOptOut } from '~/components/ui/AnalyticsOptOut/AnalyticsOptOut';
import { Markdown } from '~/components/ui/Markdown/Markdown';
import { PageShell } from '~/components/ui/PageShell/PageShell';
import privacy from '~/content/legal/privacy.md?raw';
import { pageMeta } from '~/content/site';

export const meta = () =>
  pageMeta('Privacy Policy', 'How Narua Design collects and protects your data.');

export default function Privacy() {
  return (
    <PageShell>
      <Markdown>{privacy}</Markdown>
      <AnalyticsOptOut />
    </PageShell>
  );
}
