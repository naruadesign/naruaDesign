import { describe, expect, it } from 'vitest';
import { sanitizeRichText } from './sanitize';

describe('sanitizeRichText', () => {
  it('keeps formatting, lists, tables and safe links', () => {
    const html =
      '<h2>Brief</h2><p><strong>Bold</strong> <em>it</em> <a href="https://figma.com">Figma</a></p><ul><li>One</li></ul><table><tbody><tr><td>A</td></tr></tbody></table>';
    const clean = sanitizeRichText(html);
    expect(clean).toContain('<h2>Brief</h2>');
    expect(clean).toContain('<table>');
    expect(clean).toContain(
      'href="https://figma.com" target="_blank" rel="noopener noreferrer nofollow"',
    );
  });

  it('removes scripts, event handlers, styles and javascript: links', () => {
    const clean = sanitizeRichText(
      '<p onclick="steal()" style="color:red">Hi</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><iframe src="https://evil"></iframe>',
    );
    expect(clean).toBe('<p>Hi</p><a target="_blank" rel="noopener noreferrer nofollow">x</a>');
  });
});
