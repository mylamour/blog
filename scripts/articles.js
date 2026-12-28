'use strict';

const { encodeURL } = require('hexo-util');
const { plainText, summary } = require('../lib/article-text');
hexo.extend.helper.register('article_summary', summary);

// The theme already prints the article title as H1. Shift legacy Markdown
// headings as a group, keeping anchor IDs and the original sources intact.
hexo.extend.filter.register('after_post_render', data => {
  if (['post', 'page'].includes(data.layout) && /<h1\b/i.test(data.content)) {
    data.content = data.content.replace(/<(\/?h)([1-5])(?=[\s>])/gi,
      (_, prefix, level) => '<' + prefix + (Number(level) + 1));
  }
  return data;
});

hexo.extend.generator.register('search', locals => ({
  path: 'search.json',
  data: JSON.stringify(locals.posts.sort('-date').map(post => ({
    title: post.title,
    url: encodeURL('/' + post.path),
    content: plainText(post.content),
    topics: post.categories.toArray().concat(post.tags.toArray()).map(item => item.name).join(' ')
  })))
}));
