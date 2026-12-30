import fs from 'node:fs';
import path from 'node:path';
import { Ledger } from './ledger.js';
import { freshCatalogue } from './seed/catalogue.js';
import { defaultMandate } from './mandate.js';

// Persistent state on disk (gitignored data/): ledger JSONL append-only,
// catalogue+mandate snapshot. Yesterday's ledger survives sleep/restart.
export class Store {
  constructor(dir = process.env.BELIGA_DATA || path.join(process.cwd(), 'data')) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.ledgerPath = path.join(dir, 'ledger.jsonl');
    this.statePath = path.join(dir, 'state.json');
    this.ledger = new Ledger();
    if (fs.existsSync(this.ledgerPath)) {
      for (const line of fs.readFileSync(this.ledgerPath, 'utf8').split('\n')) {
        if (line.trim()) this.ledger.receipts.push(JSON.parse(line));
      }
    }
    let saved = null;
    if (fs.existsSync(this.statePath)) saved = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
    this.catalogue = saved?.catalogue ?? freshCatalogue();
    this.mandate = saved?.mandate ?? defaultMandate();
    if (!Number.isInteger(this.mandate.codCapRupiah)) this.mandate.codCapRupiah = 0; // pre-COD state: never auto
    this.pending = saved?.pending ?? [];
    this.holds = saved?.holds ?? [];
    const orig = this.ledger.append.bind(this.ledger);
    this.ledger.append = (entry) => {
      const r = orig(entry);
      fs.appendFileSync(this.ledgerPath, JSON.stringify(r) + '\n');
      return r;
    };
  }
  save() {
    fs.writeFileSync(this.statePath, JSON.stringify(
      { catalogue: this.catalogue, mandate: this.mandate, pending: this.pending, holds: this.holds }, null, 2));
  }
}
