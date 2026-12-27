// Network drives and shares that do not answer now: asking for a file there holds the whole app for about 20 seconds. So each
// one is asked first without holding it (ask), and what is on one that gives no answer in time counts as gone.
const fs = require('fs');
const path = require('path');

const gone = new Set();
const asking = new Map(); // one question at a time for each: more would use up the few file calls that run side by side
let back = () => {};
const rootOf = (file) => path.join(path.parse(file).root, path.sep).toLowerCase(); // "c:\", "\\server\share\"

const isGone = (file) => gone.size > 0 && gone.has(rootOf(file));

function question(root) {
  const answer = fs.promises.stat(root).then(() => true, (e) => /^E(PERM|ACCES)$/.test(e.code)); // no rights there: it did answer
  return answer.then((here) => {
    asking.delete(root);
    if (here && gone.delete(root)) back();
    return true;
  });
}

// files: paths on the drives that are asked. Resolves when each has answered, after wait ms at the latest.
async function ask(files, wait = 1500) {
  const roots = new Set(files.filter((f) => typeof f === 'string' && path.isAbsolute(f)).map(rootOf));
  await Promise.all(
    [...roots].map(async (root) => {
      if (!asking.has(root)) asking.set(root, question(root));
      if (!(await Promise.race([asking.get(root), new Promise((r) => setTimeout(r, wait, false))]))) gone.add(root);
    })
  );
}

// cb: one that counted as gone has answered after all (a disk that had to start up).
module.exports = { ask, isGone, onBack: (cb) => (back = cb) };
