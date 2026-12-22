// Skip one tick only after two consecutive empty batches. A busy or failed
// batch always keeps the original cadence. Each process owns one timer.
export function createAdaptiveWorker(interval, processBatch, onError) {
  let timer;
  let running;
  let empty = 0;
  let skip = false;

  function tick() {
    if (running) return;
    if (skip) {
      skip = false;
      return;
    }
    running = processBatch().then((busy) => {
      empty = busy ? 0 : empty + 1;
      skip = empty >= 2;
    }).catch((error) => {
      empty = 0;
      onError(error);
    }).finally(() => { running = undefined; });
  }

  return {
    start() {
      if (timer) return;
      empty = 0;
      skip = false;
      timer = setInterval(tick, interval);
      timer.unref();
      tick();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
      return running;
    },
  };
}
