// Shared loaders for host-side client tests. Not part of the app package.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// The inline application script up to the boot sequence, preceded by the
// generated settings.js so PAPERHOME_CONFIG exists.
function inlineApp() {
    const inline = read('index.html').split('<script>')[1].split('</script>')[0];
    const cutoff = inline.indexOf('state.starts++;');
    if (cutoff < 0) throw new Error('boot marker not found in index.html');
    return read('settings.js') + '\n' + inline.slice(0, cutoff);
}

// Selected modules followed by the inline application script.
function appSource(modules = []) {
    return modules.map(read).join('\n') + '\n' + inlineApp();
}

module.exports = {root, read, inlineApp, appSource};
