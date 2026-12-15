// Builds dist/endowriter-app.html: index.html with engine.js inlined (single file for hosting / iPhone).
const fs = require('fs'); const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(__dirname, 'engine.js'), 'utf8');
const tag = '<script src="engine.js"></script>';
if (!html.includes(tag)) throw new Error('engine.js script tag not found');
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
const ho = fs.readFileSync(path.join(__dirname, 'handoff.js'), 'utf8');
const inline = (code) => '<script>\n' + code.replace(/<\/script/g, '<\\/script') + '\n</script>';
fs.writeFileSync(path.join(__dirname, 'dist', 'endowriter-app.html'), html.replace(tag, () => inline(js)).replace('<script src="handoff.js"></script>', () => inline(ho)));
console.log('wrote dist/endowriter-app.html');
