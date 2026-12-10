// Skriver om supabase/functions/whatsapp/facts.js från webbplatsens egna uppgifter (tjänster, priser, områden, vanliga frågor),
// så att AI-svaren på WhatsApp bygger på samma fakta som webbplatsen. Kör: node scripts/whatsapp-facts.mjs
// Testet i tests/whatsapp.test.js kontrollerar att filen är uppdaterad.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { site } from '../src/config/site.js';
import { services } from '../src/data/services.js';
import { areas, counties } from '../src/data/areas.js';
import { homeFaq } from '../src/data/faq.js';

export function factsText() {
  const p = site.promises;
  const lines = [
    `Company: ${site.name} (${site.legalName}, org.nr ${site.orgNr}). Phone ${site.phone}, email ${site.email}, website ${site.url}.`,
    `Office: ${site.address.street}, ${site.address.postalCode} ${site.address.city}. Open ${site.hours.text}. We answer ${site.responseTime}.`,
    `F-skatt, approved for RUT. Liability insurance with ${site.insurer}. Moves follow Bohag 2010.`,
    `Free cancellation up to ${p.lateCancelHours} hours before the job. Invoice, ${p.invoiceDays} days to pay. No payment in advance.`,
    `Move-out cleaning: ${p.inspectionGuaranteeDays} days inspection guarantee, remarks fixed free within ${p.inspectionFixHours} hours.`,
    '',
    'Services and prices (as on the website):',
    ...services.map((s) => `- ${s.name}: ${s.priceFrom} (${s.priceNote}). ${s.short} Page: ${site.url}/${s.slug}`),
    `Price calculator and booking: ${site.url}/boka`,
    '',
    'Areas we work in:',
    ...counties.map((c) => `- ${c.name}: ${areas.filter((a) => a.county === c.key).map((a) => a.name).join(', ')}`),
    '',
    'Common questions and answers:',
    ...[...homeFaq, ...services.flatMap((s) => s.faq ?? [])].map((f) => `Q: ${f.q}\nA: ${f.a}`),
  ];
  return lines.join('\n');
}

export function factsModule() {
  return `// Skapad av scripts/whatsapp-facts.mjs från webbplatsens uppgifter. Ändra inte för hand.\nexport const FACTS = ${JSON.stringify(factsText())};\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../supabase/functions/whatsapp/facts.js', import.meta.url), factsModule());
  console.log('Wrote supabase/functions/whatsapp/facts.js');
}
