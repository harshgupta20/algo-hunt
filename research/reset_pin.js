// Forgot the Portfolio PIN? `node reset_pin.js` (or double-click Reset_PIN.bat) removes it.
// It writes pinReset = now into portfolios.json; the dashboard drops any PIN that was set before that moment,
// including a copy kept in the browser. Your portfolios are not touched.
const fs = require('fs'), path = require('path'), F = path.join(__dirname, 'portfolios.json');
let o = { updated: 0, profiles: [{ id: 'p1', name: 'Portfolio 1', holdings: [] }] };
try { o = JSON.parse(fs.readFileSync(F, 'utf8')); fs.copyFileSync(F, F + '.bak'); } catch (e) { }
delete o.lock; o.pinReset = Date.now(); o.updated = Date.now();
fs.writeFileSync(F, JSON.stringify(o, null, 1));
console.log('PIN removed. Reload the dashboard (rebuilding it now)...');
