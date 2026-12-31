const kinds = [
  'account', 'user', 'item', 'category', 'request', 'request_line',
  'purchase', 'purchase_line', 'receiving', 'count', 'movement', 'operation',
];

export class TestScope {
  #runPrefix;
  #ids = new Map(kinds.map((kind) => [kind, new Set()]));

  constructor(runPrefix) {
    if (typeof runPrefix !== 'string' || !/^TEST_[A-Za-z0-9_-]+_$/.test(runPrefix)) {
      throw new Error('Scope prefix must be a unique TEST_ run prefix ending in _');
    }
    this.#runPrefix = runPrefix;
  }

  #records(kind, id) {
    if (!this.#ids.has(kind)) throw new Error(`Unknown scope kind: ${kind}`);
    if (typeof id !== 'string' || !id.trim()) throw new Error('Scope ID must be nonempty');
    return this.#ids.get(kind);
  }

  // The caller must obtain this proof from a DB read, never from its create payload.
  register(kind, id, proof) {
    const records = this.#records(kind, id);
    if (proof?.readConfirmed !== true || proof.runPrefix !== this.#runPrefix
      || typeof proof.marker !== 'string' || !proof.marker.startsWith(this.#runPrefix)) {
      throw new Error(`Missing TEST ownership read proof for ${kind}: ${id}`);
    }
    records.add(id);
    return id;
  }

  require(kind, id) {
    if (!this.#records(kind, id).has(id)) {
      throw new Error(`Unregistered TEST ${kind}: ${id}`);
    }
    return id;
  }
}
