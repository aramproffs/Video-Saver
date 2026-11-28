const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const file = path.join(app.getPath('userData'), 'settings.json');
let data;

function get() {
  if (!data) {
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {}
    data = { saveDir: app.getPath('downloads'), theme: 'light', history: [], ...saved };
  }
  return data;
}

function save(patch) {
  Object.assign(get(), patch);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return data;
}

module.exports = { get, save };
