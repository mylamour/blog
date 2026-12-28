'use strict';

const { unescapeHTML, stripHTML } = require('hexo-util');

function plainText(html) {
  // Preserve word boundaries across paragraphs without splitting inline code.
  const text = String(html || '')
    .replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(?:br|p|h[1-6]|div|li|td|th|pre|figure)\b[^>]*>/gi, ' ');
  return unescapeHTML(stripHTML(text)).replace(/\s+/g, ' ').trim();
}

function summary(html) {
  const text = plainText(String(html || '').replace(/<(h[1-6]|figure|pre)\b[^>]*>[\s\S]*?<\/\1>/gi, ' '));
  if (text.length <= 195) return text;
  const excerpt = text.slice(0, 190);
  const end = Math.max(excerpt.lastIndexOf('。'), excerpt.lastIndexOf('. '), excerpt.lastIndexOf('？'));
  if (end >= 80) return excerpt.slice(0, end + 1);
  return excerpt.replace(/\s+\S{0,30}$/, '').trimEnd() + '…';
}

module.exports = { plainText, summary };
