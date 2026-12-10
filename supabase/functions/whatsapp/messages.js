// WhatsApp: rena funktioner utan nätverk, som både funktionen och administrationen använder och som går att testa.
const TZ = 'Europe/Stockholm';

/** Svenska nummer i samma form som WhatsApp skickar dem: 46701234567. Tomt om det inte är ett nummer. */
export function waPhone(value) {
  let d = String(value ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = `46${d.slice(1)}`;
  if (d.startsWith('460')) d = `46${d.slice(3)}`;
  return d.length >= 8 && d.length <= 15 ? d : '';
}

/** Numret som det visas: +46 70 123 45 67 för svenska mobilnummer, annars +<siffror>. */
export function showPhone(phone) {
  const d = String(phone ?? '');
  const m = d.match(/^46(7\d)(\d{3})(\d{2})(\d{2})$/);
  return m ? `+46 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : `+${d}`;
}

/** Numren {{1}}, {{2}} … som finns i en malltext, i ordning. */
export function placeholders(body) {
  return [...new Set([...String(body ?? '').matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
}

/** Malltexten med värdena insatta. values[0] är {{1}}. */
export function fillTemplate(body, values) {
  return String(body ?? '').replace(/\{\{\s*(\d{1,2})\s*\}\}/g, (all, n) => {
    const v = values?.[Number(n) - 1];
    return v === undefined || v === null || v === '' ? all : String(v);
  });
}

// Det som kan fyllas i automatiskt i en mall. "text" är en fast text som skrivs in i administrationen.
export const FIELDS = [
  { key: 'namn', label: 'First name' },
  { key: 'datum', label: 'Date (e.g. fredag 12 december)' },
  { key: 'tid', label: 'Time (e.g. 08:00)' },
  { key: 'adress', label: 'Address' },
  { key: 'tjanst', label: 'Service (e.g. flyttstädning)' },
  { key: 'omdome', label: 'Google review link' },
  { key: 'mina_sidor', label: 'Link to Mina sidor' },
  { key: 'text', label: 'Fixed text' },
];

const SERVICE_SV = {
  flytt: 'flytt',
  flyttstadning: 'flyttstädning',
  paket: 'flytt och flyttstädning',
  hemstadning: 'hemstädning',
  storstadning: 'storstädning',
  fonsterputs: 'fönsterputs',
  kontor: 'kontorsstädning',
  pianoflytt: 'pianoflytt',
  annat: 'uppdrag',
};

const dayFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Förnamnet, eller hela namnet för företag. */
export function firstName(name, kind) {
  const n = String(name ?? '').trim();
  if (!n) return '';
  return kind === 'company' ? n : n.split(/\s+/)[0];
}

/**
 * Värdet för ett fält. ctx: { customer: {name, kind}, job: {starts_at, street, city, service}, reviewUrl, portalUrl }.
 * Returnerar '' om värdet saknas.
 */
export function fieldValue(field, ctx) {
  const key = typeof field === 'string' ? field : field?.key;
  const job = ctx?.job;
  switch (key) {
    case 'namn':
      return firstName(ctx?.customer?.name, ctx?.customer?.kind);
    case 'datum':
      return job?.starts_at ? dayFmt.format(new Date(job.starts_at)) : '';
    case 'tid':
      return job?.starts_at ? timeFmt.format(new Date(job.starts_at)) : '';
    case 'adress':
      return [job?.street, job?.city].filter(Boolean).join(', ');
    case 'tjanst':
      return job?.service ? (SERVICE_SV[job.service] ?? 'uppdrag') : '';
    case 'omdome':
      return ctx?.reviewUrl ?? '';
    case 'mina_sidor':
      return ctx?.portalUrl ?? '';
    case 'text':
      return typeof field === 'object' ? String(field.text ?? '') : '';
    default:
      return '';
  }
}

/** Värdena för en malls platshållare, i ordning. fields[i] fyller {{i+1}}. Saknade värden blir ''. */
export function templateValues(body, fields, ctx) {
  const n = placeholders(body);
  const max = n.length ? n[n.length - 1] : 0;
  return Array.from({ length: max }, (_, i) => fieldValue(fields?.[i] ?? null, ctx));
}

/** Om kunden har skrivit de senaste 24 timmarna. Då får vi skriva fritt, annars bara med en godkänd mall. */
export function windowOpen(lastInAt, now = Date.now()) {
  if (!lastInAt) return false;
  return new Date(now).getTime() - new Date(lastInAt).getTime() < 24 * 3600e3;
}

/** Kunden vill inte ha fler utskick. */
export const isStop = (text) => /^\s*(stop|stopp|avsluta|avregistrera|unsubscribe)\s*[.!]?\s*$/i.test(String(text ?? ''));

// Personnummer skickas aldrig till AI-tjänsten.
const PNR = /\b(?:19|20)?\d{6}[-+ ]?(?:\d{4}|[xX]{4})\b/g;
export function stripPnr(text) {
  return String(text ?? '').replace(PNR, (m) => (/^0\d/.test(m.replace(/\D/g, '')) ? m : '[personnummer borttaget]'));
}

/** Metas leveransstatus på svenska. */
export const STATUS = { sent: 'skickat', delivered: 'levererat', read: 'last', failed: 'fel' };
const RANK = { skickat: 1, levererat: 2, last: 3, fel: 4 };
/** Den nya statusen, utan att gå bakåt (Meta kan skicka "levererat" efter "läst"). */
export function nextStatus(current, incoming) {
  const next = STATUS[incoming] ?? null;
  if (!next) return current ?? null;
  if (!current) return next;
  return (RANK[next] ?? 0) > (RANK[current] ?? 0) ? next : current;
}

/** Trådar (en per nummer) ur meddelanden sorterade äldst först. */
export function threadsFrom(messages, threads = []) {
  const meta = new Map(threads.map((t) => [t.phone, t]));
  const by = new Map();
  for (const m of messages) {
    if (!by.has(m.phone)) by.set(m.phone, { phone: m.phone, name: null, messages: [], last: null, lastIn: null, unread: 0, ...(meta.get(m.phone) ?? {}) });
    const t = by.get(m.phone);
    t.messages.push(m);
    t.last = m;
    if (m.direction === 'in') {
      t.lastIn = m.created_at;
      if (m.name) t.name = m.name;
      if (!t.read_at || m.created_at > t.read_at) t.unread += 1;
    }
  }
  return [...by.values()].sort((a, b) => (b.last?.created_at ?? '').localeCompare(a.last?.created_at ?? ''));
}

// Förslag på mallar att skapa hos Meta. Har en hämtad mall samma namn fylls fälten i automatiskt.
export const SUGGESTED = [
  {
    name: 'tostad_bokning',
    use: 'Booking confirmation',
    category: 'UTILITY',
    body: 'Hej {{1}}! Tack för din bokning hos TO Städ & Flytt. Vi kommer {{2}} kl. {{3}} till {{4}} för {{5}}. Svara här om något behöver ändras.',
    fields: [{ key: 'namn' }, { key: 'datum' }, { key: 'tid' }, { key: 'adress' }, { key: 'tjanst' }],
  },
  {
    name: 'tostad_paminnelse',
    use: 'Reminder the day before',
    category: 'UTILITY',
    body: 'Hej {{1}}! En påminnelse om att vi kommer i morgon, {{2}} kl. {{3}}, till {{4}}. Svara här om du har frågor.',
    fields: [{ key: 'namn' }, { key: 'datum' }, { key: 'tid' }, { key: 'adress' }],
  },
  {
    name: 'tostad_omdome',
    use: 'Review request',
    category: 'MARKETING',
    body: 'Hej {{1}}! Tack för att du valde TO Städ & Flytt. Vi blir jätteglada om du vill berätta hur det gick i ett omdöme på Google: {{2}}',
    fields: [{ key: 'namn' }, { key: 'omdome' }],
  },
  {
    name: 'tostad_erbjudande',
    use: 'Offer (broadcast)',
    category: 'MARKETING',
    body: 'Hej {{1}}! {{2}} Svara STOPP om du inte vill få fler erbjudanden från oss.',
    fields: [{ key: 'namn' }, { key: 'text', text: '' }],
  },
];
