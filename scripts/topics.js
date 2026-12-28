'use strict';

const { topicsFor } = require('../lib/topics');

hexo.extend.filter.register('before_generate', async () => {
  // Hexo invalidates locals only after before_generate. A previously cached
  // posts query can be empty or partial while source files are being loaded.
  for (const post of hexo.model('Post').toArray()) {
    if (post.notPublished()) continue;
    const original = post.tags.map(tag => tag.name);
    const topics = [...new Set(original.flatMap(topicsFor))];
    if (topics.length !== original.length || topics.some((name, i) => name !== original[i])) {
      await post.setTags(topics);
    }
  }
}, 6);
