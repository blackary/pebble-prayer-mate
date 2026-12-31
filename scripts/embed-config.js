const fs = require('node:fs');
const core = fs.readFileSync('src/pkjs/core.js', 'utf8');
fs.writeFileSync('web/core.js', core);
const html = fs.readFileSync('web/index.html', 'utf8').replace('<script src="core.js"></script>', '<script>' + core + '</script>').replace('<script src="app.js"></script>', '<script>' + fs.readFileSync('web/app.js', 'utf8') + '</script>');
fs.writeFileSync('src/pkjs/config-html.js', 'module.exports = ' + JSON.stringify(html) + ';\n');
console.log('Embedded private import screen.');
