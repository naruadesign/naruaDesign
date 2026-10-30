import { describe, expect, it } from 'vitest';
import { escapeHtml, singleLine } from './html';

describe('escapeHtml', () => {
  it('neutralises HTML and script tags', () => {
    expect(escapeHtml('<script>alert("x")</script> & \'y\'')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
  });
});

describe('singleLine', () => {
  it('strips line breaks used for header injection', () => {
    expect(singleLine('Hello\r\nBcc: victim@example.com')).toBe('Hello Bcc: victim@example.com');
  });
});
