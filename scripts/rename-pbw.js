const fs = require('node:fs');
const path = require('node:path');

const buildDir = path.join(__dirname, '..', 'build');
const files = fs.readdirSync(buildDir).filter(f => f.endsWith('.pbw') && f !== 'prayer-path.pbw');
if (files.length === 0) {
  console.error('No .pbw file found in build/');
  process.exit(1);
}
// Take the first .pbw (there should be only one from the build)
const src = path.join(buildDir, files[0]);
const dst = path.join(buildDir, 'prayer-path.pbw');
fs.cpSync(src, dst);
console.log('Renamed %s -> prayer-path.pbw', files[0]);
