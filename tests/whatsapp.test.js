import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { waPhone, showPhone, placeholders, fillTemplate, fieldValue, templateValues, windowOpen, isStop, stripPnr, nextStatus, threadsFrom, firstName, SUGGESTED } from '../supabase/functions/whatsapp/messages.js';
import { factsModule } from '../scripts/whatsapp-facts.mjs';
import { whatsappNotification } from '../supabase/functions/push/messages.js';

test('waPhone gör om svenska nummer till WhatsApps form', () => {
  assert.equal(waPhone('070-123 45 67'), '46701234567');
  assert.equal(waPhone('+46 70 123 45 67'), '46701234567');
  assert.equal(waPhone('0046701234567'), '46701234567');
  assert.equal(waPhone('+460701234567'), '46701234567');
  assert.equal(waPhone('+44 7700 900123'), '447700900123');
  assert.equal(waPhone('123'), '');
  assert.equal(waPhone(null), '');
});

test('showPhone visar svenska mobilnummer läsbart', () => {
  assert.equal(showPhone('46701234567'), '+46 70 123 45 67');
  assert.equal(showPhone('447700900123'), '+447700900123');
});

test('platshållare och ifyllnad', () => {
  assert.deepEqual(placeholders('Hej {{1}}, vi kommer {{3}} kl {{2}}. {{1}}'), [1, 2, 3]);
  assert.deepEqual(placeholders('Inga'), []);
  assert.equal(fillTemplate('Hej {{1}}! {{2}}', ['Anna', 'Välkommen']), 'Hej Anna! Välkommen');
  assert.equal(fillTemplate('Hej {{1}}! {{2}}', ['Anna']), 'Hej Anna! {{2}}');
});

test('fält fylls från kund och jobb i svensk tid', () => {
  const ctx = { customer: { name: 'Anna Svensson', kind: 'private' }, job: { starts_at: '2026-12-11T07:00:00Z', street: 'Storgatan 1', city: 'Eskilstuna', service: 'flyttstadning' }, reviewUrl: 'https://r' };
  assert.equal(fieldValue('namn', ctx), 'Anna');
  assert.equal(fieldValue('datum', ctx), 'fredag 11 december');
  assert.equal(fieldValue('tid', ctx), '08:00');
  assert.equal(fieldValue('adress', ctx), 'Storgatan 1, Eskilstuna');
  assert.equal(fieldValue('tjanst', ctx), 'flyttstädning');
  assert.equal(fieldValue('omdome', ctx), 'https://r');
  assert.equal(fieldValue({ key: 'text', text: '10 % rabatt' }, ctx), '10 % rabatt');
  assert.equal(fieldValue('mina_sidor', ctx), '');
  assert.equal(firstName('Städbolaget AB', 'company'), 'Städbolaget AB');
  const tpl = SUGGESTED.find((s) => s.name === 'tostad_bokning');
  assert.equal(fillTemplate(tpl.body, templateValues(tpl.body, tpl.fields, ctx)), 'Hej Anna! Tack för din bokning hos TO Städ & Flytt. Vi kommer fredag 11 december kl. 08:00 till Storgatan 1, Eskilstuna för flyttstädning. Svara här om något behöver ändras.');
});

test('föreslagna mallar har ett fält för varje platshållare', () => {
  for (const s of SUGGESTED) assert.equal(s.fields.length, placeholders(s.body).length, s.name);
});

test('24-timmarsfönstret', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.equal(windowOpen('2026-12-09T13:00:00Z', now), true);
  assert.equal(windowOpen('2026-12-09T11:00:00Z', now), false);
  assert.equal(windowOpen(null, now), false);
});

test('STOPP känns igen, men inte i en mening', () => {
  for (const t of ['STOPP', 'stop', ' Avsluta. ', 'Stopp!']) assert.equal(isStop(t), true, t);
  for (const t of ['stopp vid porten', 'Kan ni stoppa in en extra städning?', '']) assert.equal(isStop(t), false, t);
});

test('personnummer tas bort, telefonnummer blir kvar', () => {
  assert.equal(stripPnr('Mitt pnr är 19850101-1234'), 'Mitt pnr är [personnummer borttaget]');
  assert.equal(stripPnr('850101-1234 och 0701234567'), '[personnummer borttaget] och 0701234567');
});

test('leveransstatus går aldrig bakåt', () => {
  assert.equal(nextStatus(null, 'sent'), 'skickat');
  assert.equal(nextStatus('last', 'delivered'), 'last');
  assert.equal(nextStatus('skickat', 'read'), 'last');
  assert.equal(nextStatus('skickat', 'failed'), 'fel');
  assert.equal(nextStatus('levererat', 'okänd'), 'levererat');
});

test('trådar: senaste först, olästa räknas efter read_at', () => {
  const msgs = [
    { phone: '46701', direction: 'in', name: 'Anna', body: 'Hej', created_at: '2026-12-10T08:00:00Z' },
    { phone: '46702', direction: 'in', name: null, body: 'Pris?', created_at: '2026-12-10T09:00:00Z' },
    { phone: '46701', direction: 'out', body: 'Hej Anna', created_at: '2026-12-10T08:05:00Z' },
    { phone: '46701', direction: 'in', name: 'Anna', body: 'Tack', created_at: '2026-12-10T10:00:00Z' },
  ];
  const t = threadsFrom(msgs, [{ phone: '46701', read_at: '2026-12-10T08:30:00Z', ai_off: true }]);
  assert.deepEqual(t.map((x) => x.phone), ['46701', '46702']);
  assert.equal(t[0].unread, 1);
  assert.equal(t[0].name, 'Anna');
  assert.equal(t[0].ai_off, true);
  assert.equal(t[1].unread, 1);
  assert.equal(t[0].last.body, 'Tack');
});

test('AI:ns fakta är uppdaterade från webbplatsen (kör node scripts/whatsapp-facts.mjs)', () => {
  assert.equal(readFileSync(new URL('../supabase/functions/whatsapp/facts.js', import.meta.url), 'utf8'), factsModule());
});

test('pushnotis om WhatsApp', () => {
  assert.deepEqual(whatsappNotification({ phone: '46701234567', name: 'Anna', handoff: false }), { title: 'New WhatsApp message', body: 'From Anna', url: '/admin/whatsapp?p=46701234567', tag: 'wa-46701234567' });
  assert.equal(whatsappNotification({ phone: '46701234567', name: '', handoff: true }).title, 'WhatsApp needs you');
});
