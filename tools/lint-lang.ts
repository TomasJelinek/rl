/**
 * The data linter: checks the language pack against what the simulation
 * thinks in, and counts what there is.
 *
 *   npm run lint:lang
 */
import { EN } from '../src/data/lang/en.ts';
import { lintLanguage } from '../src/sim/talk/lint.ts';
import { dataNames } from './names.ts';

const report = lintLanguage(EN, dataNames());
console.log(`Language pack "${EN.id}": ${report.words} words (${report.entries} entries for ${report.meanings} meanings), ${report.patterns} sentence patterns.`);
for (const error of report.errors) console.log(`  ✗ ${error}`);
if (report.words < 600) console.log(`  ✗ fewer than 600 words`);
if (report.patterns < 60) console.log(`  ✗ fewer than 60 patterns`);
if (report.errors.length > 0 || report.words < 600 || report.patterns < 60) process.exit(1);
console.log('  Nothing wrong.');
