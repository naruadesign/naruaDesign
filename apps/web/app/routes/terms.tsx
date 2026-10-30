import { Markdown } from '~/components/ui/Markdown/Markdown';
import { PageShell } from '~/components/ui/PageShell/PageShell';
import terms from '~/content/legal/terms.md?raw';
import { pageMeta } from '~/content/site';

export const meta = () =>
  pageMeta('Terms & Conditions', 'The terms that apply to using Narua Design.');

export default function Terms() {
  return (
    <PageShell>
      <Markdown>{terms}</Markdown>
    </PageShell>
  );
}
