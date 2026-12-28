#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { loadTrackedInventory } = require('../lib/content-inventory');
const { printDiagnostics, exitCodeFor } = require('../lib/diagnostics');
const { validateGeneratedSite } = require('../lib/generated-audit');

function parseArguments(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index];
    const value = argv[index + 1];
    if (!['--site', '--dir'].includes(name) || !value || values[name]) {
      throw new Error('usage: check-generated --site zh|en|auto --dir PATH');
    }
    values[name] = value;
  }
  if (values['--site'] === 'auto') {
    const configs = (process.env.HEXO_CONFIG || '_config.yml').split(',');
    values['--site'] = configs.some(file => path.basename(file.trim()) === '_config.en.yml') ? 'en' : 'zh';
  }
  if (!['zh', 'en'].includes(values['--site']) || !values['--dir']) {
    throw new Error('usage: check-generated --site zh|en|auto --dir PATH');
  }
  return { siteId: values['--site'], publicDir: path.resolve(values['--dir']) };
}

async function main() {
  try {
    const input = parseArguments(process.argv.slice(2));
    const inventory = await loadTrackedInventory(process.cwd());
    const linkBaselineFile = path.resolve(__dirname, '../config/link-baseline.json');
    const linkBaseline = JSON.parse(await readFile(linkBaselineFile, 'utf8'));
    const diagnostics = await validateGeneratedSite({
      ...input,
      inventory,
      linkBaseline: linkBaseline[input.siteId],
      linkBaselineFile
    });
    printDiagnostics(diagnostics);
    process.exitCode = exitCodeFor(diagnostics);
  } catch (cause) {
    process.stderr.write(`check-generated: ${cause.message}\n`);
    process.exitCode = 2;
  }
}

main();
