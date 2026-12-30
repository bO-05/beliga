// Run on the Sprite: seed Pinecone beliga-promo index with catalogue +
// expired promo, run Box scene once. Gateway env vars required.
import { pineconeSeed, boxScene } from './connectors.js';

const seeded = await pineconeSeed();
console.log('pinecone', JSON.stringify(seeded));
await new Promise(r => setTimeout(r, 5000)); // index freshness
const scene = await boxScene([]);
console.log('box', JSON.stringify(scene, null, 2));
