const { kindOf } = require('./errors');

const MAX = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs start() until it succeeds. Transient errors get up to 3 retries with a growing pause;
// network errors while offline wait until the connection is back (no retry is used up). Cancel or pause stops it at any point.
// waitsFor(): what it says meanwhile.
function withRetry(start, { onStatus, isOnline, waitsFor = () => 'Waiting for connection' }) {
  let job = null;
  let stopped = null; // 'cancel' | 'pause'
  const stopError = () =>
    stopped === 'pause' ? Object.assign(new Error('Paused'), { paused: true }) : Object.assign(new Error('Download canceled.'), { cancelled: true });
  const wait = async (ms) => {
    for (let t = 0; t < ms && !stopped; t += 250) await sleep(250);
    if (stopped) throw stopError();
  };

  const promise = (async () => {
    for (let attempt = 0; ; ) {
      if (stopped) throw stopError();
      job = start();
      try {
        return await job.promise;
      } catch (e) {
        if (stopped || e.cancelled || e.paused) throw stopped ? stopError() : e;
        const kind = kindOf(e.message);
        // Offline: wait for the connection (no retry used up). Online, a site that times out or refuses is retried
        // like any other error, so it fails in the end instead of waiting forever.
        if (kind === 'network' && !isOnline()) {
          do {
            onStatus({ stage: waitsFor() });
            await wait(5000);
          } while (!isOnline());
          continue;
        }
        if (kind === 'permanent' || attempt >= MAX) throw e;
        attempt++;
        onStatus({ stage: `Retrying (${attempt} of ${MAX})` });
        await wait(2000 * attempt);
      }
    }
  })();

  const stop = (how) => {
    stopped = how;
    if (how === 'pause') job?.pause();
    else job?.cancel();
  };
  return { promise, cancel: () => stop('cancel'), pause: () => stop('pause') };
}

module.exports = { withRetry, MAX };
