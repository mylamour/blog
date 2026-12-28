'use strict';

const { slugize } = require('hexo-util');

// Only expand a legacy label when every part matches an existing topic.
// New phrases (including multi-word array entries) stay intact.
const names = [
  'AI and Machine Learning', 'Data Mining', 'Intrusion Detection', 'Security Operations',
  'Security Architecture', 'Security Engineering', 'Security Development', 'Security Products',
  'Security Insights', 'Application Security', 'Data Security', 'Endpoint Security',
  'Fundamental Security', 'Crawlers and Anti-Crawlers', 'AI Co-creation', 'Incident Response',
  'Tools', 'Tips', 'Archive', 'Forensics', 'AWS', 'IAC', 'Fuzzing',
  'AI与机器学习', '学习数据挖掘', '入侵检测与反入侵', '安全运维', '安全运营', '安全架构',
  '安全研发', '基础安全', '应用安全', '安全产品', '安全洞见', '数据安全', '终端安全',
  '工具', '实习笔记', '全栈', '小技巧', '旧文迁移', '爬虫与反爬虫', '取证', '应急响应',
  'AI安全', 'AI共创', 'Linux', 'SSH', 'Mongo', 'Tesseract'
];
const aliases = {
  'AI 软件工程': 'AI软件工程',
  'AI & Machine Learning': 'AI and Machine Learning',
  'AI and ML': 'AI and Machine Learning',
  'Learning Data Mining': 'Data Mining',
  'Intrusion Detection and Anti-Intrusion': 'Intrusion Detection',
  'Intrusion Detection and Counter-Intrusion': 'Intrusion Detection',
  'Spider & Anti-Spider': 'Crawlers and Anti-Crawlers',
  'Security Insight': 'Security Insights',
  'Security R&D': 'Security Development',
  'Security Dev': 'Security Development',
  'Secure Development': 'Security Development',
  'Basic Security': 'Fundamental Security',
  Fundamentals: 'Fundamental Security',
  Tool: 'Tools',
  Archived: 'Archive',
  'Legacy Migration': 'Archive',
  'Legacy Post': 'Archive',
  Legacy: 'Archive'
};
const key = name => name.toLowerCase().replace(/[-\s]+/g, ' ').trim();
const phrases = [...names.map(name => [name, name]), ...Object.entries(aliases)]
  .map(([label, topic]) => [key(label), topic])
  .sort(([a], [b]) => b.length - a.length);

function topicsFor(name) {
  let rest = key(name);
  const result = [];
  while (rest) {
    const match = phrases.find(([label]) => rest === label || rest.startsWith(label + ' '));
    if (!match) return [name];
    result.push(match[1]);
    rest = rest.slice(match[0].length).trim();
  }
  return result;
}

function topicRedirects(posts, site) {
  const path = name => '/tags/' + encodeURI(slugize(name, { transform: site === 'en' ? 1 : 0 })) + '/';
  const targets = new Set();
  const redirects = new Map();
  for (const post of posts.values()) {
    for (const tag of [].concat(post.data?.tags || [])) {
      const topics = topicsFor(tag).map(path);
      for (const route of topics) targets.add(route);
      redirects.set(path(tag), topics[0]);
    }
  }
  return [...redirects].filter(([from]) => !targets.has(from))
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([source, target]) => ({ source, target, status: 301 }));
}

module.exports = { topicsFor, topicRedirects };
