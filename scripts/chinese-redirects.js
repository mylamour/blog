'use strict';

const { slugize } = require('hexo-util');
const { postPath } = require('../lib/site-policy');
const { topicRedirects } = require('../lib/topics');
const { loadTrackedInventory } = require('../lib/content-inventory');

hexo.extend.generator.register('chinese_redirects', async () => {
  if (hexo.config.language !== 'zh-CN') return [];
  const { zhByKey } = await loadTrackedInventory(hexo.base_dir);
  const paths = new Set([...zhByKey.keys()].map(key => postPath('zh', key)));
  const rules = [];
  // Old switches and cached English redirects linked to slugified filenames.
  for (const path of paths) {
    const alias = '/' + encodeURI(slugize(decodeURI(path.slice(1, -1)))) + '/';
    if (!paths.has(alias)) rules.push(alias + ' ' + path + ' 301');
  }
  for (const rule of topicRedirects(zhByKey, 'zh')) {
    rules.push(rule.source + ' ' + rule.target + ' 301');
  }
  return { path: '_redirects', data: rules.join('\n') + '\n' };
});
