// Small worker pool. Each worker holds its own engine (~45 MB), so the pool
// size is capped; on phones / low-memory devices it stays at 3 or less.

export function defaultPoolSize() {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory; // GB; undefined outside Chromium
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const small = mobile || (mem !== undefined && mem <= 4);
  let n = Math.max(1, cores - 1);
  n = Math.min(n, small ? 3 : 6);
  return n;
}

export class Pool {
  constructor(size) {
    this.workers = [];
    this.idle = [];
    this.queue = [];
    this.pending = new Map();
    this.nextId = 1;
    this.target = size;
    for (let i = 0; i < size; i++) this._spawn();
  }
  get size() { return this.target; }

  _spawn() {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (ev) => this._done(w, ev.data);
    w.onerror = (ev) => this._crash(w, ev);
    w.onmessageerror = (ev) => this._crash(w, ev);
    this.workers.push(w);
    this.idle.push(w);
    return w;
  }

  run(task, transfer = []) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, transfer, resolve, reject });
      this._pump();
    });
  }

  /** Drop queued (not yet started) tasks, rejecting them with 'cancelled'. */
  cancelQueued(pred = () => true) {
    const keep = [];
    for (const job of this.queue) {
      if (pred(job.task)) job.reject(new Error('cancelled'));
      else keep.push(job);
    }
    this.queue = keep;
  }

  _pump() {
    // Replace crashed workers lazily, only when there is work for them: a
    // worker whose module cannot load (offline, 404) would otherwise be
    // respawned in an endless loop. Each failed load rejects one task, so
    // the retries are bounded by the queue.
    while (this.queue.length > this.idle.length && this.workers.length < this.target) this._spawn();
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop();
      const job = this.queue.shift();
      const id = this.nextId++;
      this.pending.set(id, { job, w });
      w._jobId = id;
      w.postMessage({ id, task: job.task }, job.transfer);
    }
  }

  _done(w, msg) {
    if (!this.workers.includes(w)) return; // already terminated after a crash
    const p = this.pending.get(msg.id);
    this.pending.delete(msg.id);
    if (!this.idle.includes(w)) this.idle.push(w);
    if (p) {
      if (msg.ok) p.job.resolve(msg.data);
      else p.job.reject(new Error(msg.error));
    }
    this._pump();
  }

  _crash(w, ev) {
    if (!this.workers.includes(w)) return; // onerror can fire more than once
    const p = this.pending.get(w._jobId);
    if (p) {
      this.pending.delete(w._jobId);
      p.job.reject(new Error(ev.message || 'worker crashed'));
    }
    const i = this.workers.indexOf(w);
    if (i >= 0) this.workers.splice(i, 1);
    const j = this.idle.indexOf(w);
    if (j >= 0) this.idle.splice(j, 1);
    w.terminate();
    // A dead worker (module failed to load, WASM trap, …) is not reusable:
    // _pump() replaces it with a fresh one when the next task comes.
    this._pump();
  }
}
