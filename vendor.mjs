// Copies third-party runtime files from node_modules into src/vendor and src/fonts
// so the app has no network dependency. Run: npm install && npm run vendor
import { cpSync, mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const nm = 'node_modules';
const out = 'src/vendor';
for (const d of [out, 'src/fonts']) { rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); }

// pdf.js (Apache-2.0)
const pdf = join(nm, 'pdfjs-dist');
mkdirSync(join(out, 'pdfjs'), { recursive: true });
copyFileSync(join(pdf, 'build/pdf.min.js'), join(out, 'pdfjs/pdf.min.js'));
copyFileSync(join(pdf, 'build/pdf.worker.min.js'), join(out, 'pdfjs/pdf.worker.min.js'));
cpSync(join(pdf, 'cmaps'), join(out, 'pdfjs/cmaps'), { recursive: true });
cpSync(join(pdf, 'standard_fonts'), join(out, 'pdfjs/standard_fonts'), { recursive: true });
copyFileSync(join(pdf, 'LICENSE'), join(out, 'pdfjs/LICENSE'));

// mammoth (BSD-2-Clause)
mkdirSync(join(out, 'mammoth'), { recursive: true });
copyFileSync(join(nm, 'mammoth/mammoth.browser.min.js'), join(out, 'mammoth/mammoth.browser.min.js'));
if (existsSync(join(nm, 'mammoth/LICENSE'))) copyFileSync(join(nm, 'mammoth/LICENSE'), join(out, 'mammoth/LICENSE'));

// fonts (SIL OFL)
const fonts = [
  ['cairo', ['arabic', 'latin'], [400, 600, 700]],
  ['reem-kufi', ['arabic', 'latin'], [600]],
  ['aref-ruqaa', ['arabic', 'latin'], [700]]
];
for (const [name, subsets, weights] of fonts)
  for (const s of subsets) for (const w of weights)
    copyFileSync(join(nm, '@fontsource', name, 'files', `${name}-${s}-${w}-normal.woff2`), join('src/fonts', `${name}-${s}-${w}.woff2`));
console.log('vendor files updated');
