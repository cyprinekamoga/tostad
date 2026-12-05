import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestPrice } from '../src/lib/assistantPrice.js';

const basis = (b) => ({ sqm: null, rooms: null, windows2: null, windows4: null, clean_hours: null, recurring: false, company: false, same_as_last_time: false, ...b });

test('flyttstädning privat och företag', () => {
  const a = { service: 'flyttstadning', price_basis: basis({ sqm: 74 }) };
  assert.equal(suggestPrice(a).price, 4163); // 74 × 45 = 3 330 kr exkl. moms, plus moms
  assert.equal(suggestPrice(a, { company: true }).price, 8325); // utan RUT: 6 660 kr exkl. moms, plus moms
  assert.match(suggestPrice({ service: 'flyttstadning', price_basis: basis({ rooms: '1' }) }).basis, /estimated from rooms/);
});

test('fönsterputs med spröjs', () => {
  const a = { service: 'fonsterputs', price_basis: basis({ windows2: 8, windows4: 4 }) };
  assert.equal(suggestPrice(a).price, Math.round((8 * 64 + 4 * 99) * 1.25));
});

test('hemstädning regelbunden och kontor', () => {
  assert.equal(suggestPrice({ service: 'hemstadning', price_basis: basis({ clean_hours: 4, recurring: true }) }).price, 675); // 540 kr exkl. moms
  assert.equal(suggestPrice({ service: 'kontor', hours: 2, price_basis: null }).price, 623);
});

test('pris i texten går före och okänt ger null', () => {
  assert.equal(suggestPrice({ service: 'flyttstadning', price_explicit: 2500, price_basis: null }).price, 2500);
  assert.equal(suggestPrice({ service: 'flyttstadning', price_basis: null }), null);
  assert.equal(suggestPrice({ service: 'annat', price_basis: null, hours: 3 }), null);
});

test('partnerns kvm-pris används för flyttstädning', async () => {
  const { customerSqmPrice } = await import('../src/lib/assistantPrice.js');
  const products = [{ name: 'Just Move ( Städ pris)', unit: 'kvm', price: 30, vat: 25 }, { name: 'Just Move ( package price)', unit: 'tim', price: 500, vat: 25 }];
  const jm = { name: 'Just Move' };
  const a = { service: 'flyttstadning', price_basis: { sqm: 70 } };
  assert.equal(customerSqmPrice(a, jm, products).price, 2625);
  assert.equal(customerSqmPrice({ ...a, service: 'flytt' }, jm, products), null);
  assert.equal(customerSqmPrice(a, { name: 'Anna Svensson' }, products), null);
  assert.equal(customerSqmPrice({ service: 'flyttstadning', price_basis: null }, jm, products), null);
});
