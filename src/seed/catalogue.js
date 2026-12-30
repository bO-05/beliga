// Seeded demo catalogue. Labelled demo data: one scripted seller,
// packaged snacks and drinks, 12 SKUs. Prices are integer Rupiah.
// floorUnitPrice is owner-only data. It never enters a buyer reply.
export const CATALOGUE = [
  { sku: 'BLG-01', name: 'Keripik Singkong Balado 100 g', listUnitPrice: 10000, floorUnitPrice: 9500, stock: 320 },
  { sku: 'BLG-02', name: 'Kerupuk Udang 200 g', listUnitPrice: 20000, floorUnitPrice: 19000, stock: 0 },
  { sku: 'BLG-03', name: 'Kacang Atom Pedas 150 g', listUnitPrice: 15000, floorUnitPrice: 14250, stock: 140 },
  { sku: 'BLG-04', name: 'Wafer Cokelat 130 g', listUnitPrice: 12000, floorUnitPrice: 11400, stock: 85 },
  { sku: 'BLG-05', name: 'Biskuit Kelapa 200 g', listUnitPrice: 15000, floorUnitPrice: 14250, stock: 60 },
  { sku: 'BLG-06', name: 'Cokelat Batang 65 g', listUnitPrice: 8000, floorUnitPrice: 7600, stock: 18 },
  { sku: 'BLG-07', name: 'Permen Kopi, pack of 50', listUnitPrice: 5000, floorUnitPrice: 4750, stock: 200 },
  { sku: 'BLG-08', name: 'Teh Melati Botol 350 ml', listUnitPrice: 5000, floorUnitPrice: 4750, stock: 96 },
  { sku: 'BLG-09', name: 'Kopi Susu Botol 250 ml', listUnitPrice: 12000, floorUnitPrice: 11400, stock: 48 },
  { sku: 'BLG-10', name: 'Air Mineral 600 ml', listUnitPrice: 5000, floorUnitPrice: 4750, stock: 240 },
  { sku: 'BLG-11', name: 'Susu UHT Cokelat 250 ml', listUnitPrice: 8000, floorUnitPrice: 7600, stock: 72 },
  { sku: 'BLG-12', name: 'Minuman Jeruk Botol 350 ml', listUnitPrice: 6000, floorUnitPrice: 5700, stock: 54 },
];

export const EXPIRED_PROMO = {
  id: 'PROMO-NOV20',
  sku: 'BLG-01',
  promoUnitPrice: 8000,
  validFrom: '2026-11-01',
  validTo: '2026-11-30',
  sourceSentence:
    'Promo November: keripik singkong balado Rp8.000, berlaku 1 sampai 30 November 2026.',
};

export function freshCatalogue() {
  return structuredClone(CATALOGUE);
}
