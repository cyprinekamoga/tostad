// WhatsApp: chattar med kunder, automatiska meddelanden, utskick, mallar och AI-svar.
// Allt automatiskt är avstängt tills det slås på här. Meddelanden från personalen läses av jobbassistenten och visas inte här.
import { useEffect, useState } from 'preact/hooks';
import { supabase, callFunction, formatDateTime } from '../../lib/supabase.js';
import { ErrorMsg } from '../ui.jsx';
import { threadsFrom, windowOpen, showPhone, waPhone, placeholders, fillTemplate } from '../../../supabase/functions/whatsapp/messages.js';
import { readConversation } from './assistant.js';
import { Automatic, Broadcasts, Templates, AiAndSetup } from './WhatsAppSettings.jsx';

const TABS = [
  ['chattar', 'Chats'],
  ['auto', 'Automatic messages'],
  ['utskick', 'Broadcasts'],
  ['mallar', 'Templates'],
  ['ai', 'AI replies and setup'],
];
const TICK = { skickat: '✓', levererat: '✓✓', last: '✓✓ read', fel: 'Failed' };

export default function WhatsApp() {
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const [tab, setTab] = useState(params.get('tab') ?? 'chattar');
  const [status, setStatus] = useState(null);
  const [templates, setTemplates] = useState(null);
  const sb = supabase();

  const loadTemplates = () => sb.from('whatsapp_templates').select('*').order('name').then(({ data }) => setTemplates(data ?? []));
  useEffect(() => {
    callFunction('whatsapp', { action: 'status' }).then(setStatus, () => setStatus({ connected: false }));
    loadTemplates();
  }, []);

  function pick(key) {
    setTab(key);
    const u = new URL(location.href);
    u.searchParams.set('tab', key);
    if (key !== 'chattar') u.searchParams.delete('p');
    history.replaceState(null, '', u);
  }

  return (
    <>
      <div class="cp-head">
        <h2>WhatsApp</h2>
      </div>
      {status && !status.connected && (
        <p class="msg msg--error" role="status">
          WhatsApp is not connected yet, so nothing can be sent or received. See <button class="st-link" type="button" onClick={() => pick('ai')}>AI replies and setup</button>.
        </p>
      )}
      <div class="cp-tabs" role="group" aria-label="WhatsApp" style="margin-bottom:16px;flex-wrap:wrap">
        {TABS.map(([key, label]) => (
          <button type="button" aria-pressed={tab === key} onClick={() => pick(key)}>{label}</button>
        ))}
      </div>
      {tab === 'chattar' && <Chats templates={templates ?? []} initial={params.get('p')} />}
      {tab === 'auto' && <Automatic templates={templates ?? []} />}
      {tab === 'utskick' && <Broadcasts templates={templates ?? []} />}
      {tab === 'mallar' && <Templates templates={templates} reload={loadTemplates} status={status} />}
      {tab === 'ai' && <AiAndSetup status={status} />}
    </>
  );
}

function Chats({ templates, initial }) {
  const sb = supabase();
  const [threads, setThreads] = useState(null);
  const [customers, setCustomers] = useState({});
  const [open, setOpen] = useState(initial ?? null);
  const [search, setSearch] = useState('');
  const [newChat, setNewChat] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    const since = new Date(Date.now() - 90 * 864e5).toISOString();
    const [{ data: msgs }, { data: meta }, { data: staff }] = await Promise.all([
      sb.from('whatsapp_messages').select('id, phone, name, direction, kind, body, status, error, template, ai, sent_by, auto_kind, broadcast_id, handled, profile_id, customer_id, created_at').gte('created_at', since).order('created_at').limit(5000),
      sb.from('whatsapp_threads').select('*').order('last_at', { ascending: false }).limit(500),
      sb.from('profiles').select('phone'),
    ]);
    // Personalens nummer hör till jobbassistenten, inte till kundchattarna.
    const staffPhones = new Set((staff ?? []).map((p) => waPhone(p.phone)).filter(Boolean));
    const list = threadsFrom((msgs ?? []).filter((m) => !m.profile_id && !staffPhones.has(m.phone)), meta ?? []);
    setThreads(list);
    const ids = [...new Set(list.map((t) => t.customer_id).filter(Boolean))];
    if (ids.length) {
      const { data } = await sb.from('customers').select('id, name, kind, whatsapp_marketing').in('id', ids);
      setCustomers(Object.fromEntries((data ?? []).map((c) => [c.id, c])));
    }
  }

  useEffect(() => {
    load();
    // Nya meddelanden hämtas var 20:e sekund medan sidan är öppen.
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 20000);
    return () => clearInterval(t);
  }, []);

  const label = (t) => (t.customer_id && customers[t.customer_id]?.name) || t.name || showPhone(t.phone);
  const q = search.trim().toLowerCase();
  const shown = (threads ?? []).filter((t) => !q || label(t).toLowerCase().includes(q) || t.phone.includes(q.replace(/\D/g, '') || '¤'));
  const current = (threads ?? []).find((t) => t.phone === open) ?? (open ? { phone: open, messages: [], unread: 0 } : null);

  function choose(phone) {
    setOpen(phone);
    setNewChat(false);
    const u = new URL(location.href);
    u.searchParams.set('p', phone);
    history.replaceState(null, '', u);
  }

  return (
    <div class="wa-layout">
      <section class={`cp-panel wa-list${open ? ' is-hidden-mobile' : ''}`}>
        <div class="cp-head" style="margin-bottom:8px">
          <label class="visually-hidden" for="wa-search">Search chats</label>
          <input id="wa-search" type="search" placeholder="Search name or number" value={search} onInput={(e) => setSearch(e.currentTarget.value)} />
          <button class="btn btn--sm" type="button" onClick={() => { setOpen(null); setNewChat(true); }}>New chat</button>
        </div>
        <ErrorMsg error={error} />
        {!threads ? (
          <p class="muted">Loading …</p>
        ) : shown.length === 0 ? (
          <p class="muted">No chats yet. When customers write to the company number, they show up here.</p>
        ) : (
          <ul class="cp-list">
            {shown.map((t) => (
              <li>
                <button type="button" class={`cp-row${t.phone === open ? ' is-active' : ''}`} onClick={() => choose(t.phone)}>
                  <span class="cp-row-top">
                    <strong>{label(t)}</strong>
                    {t.unread > 0 ? <span class="badge badge--ny">{t.unread} new</span> : t.ai_off && t.handoff_note ? <span class="badge badge--ny">Needs you</span> : null}
                  </span>
                  <small class="wa-snippet">
                    {t.last?.direction === 'out' ? (t.last.ai ? 'AI: ' : 'You: ') : ''}
                    {t.last?.body ?? `(${t.last?.kind ?? ''})`}
                  </small>
                  <small class="muted">{t.last ? formatDateTime(t.last.created_at) : ''}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="cp-panel wa-thread">
        {newChat && <NewChat templates={templates} onSent={(phone) => { load(); choose(phone); }} onCancel={() => setNewChat(false)} />}
        {!newChat && !current && <p class="muted">Choose a chat.</p>}
        {!newChat && current && (
          <Thread
            key={current.phone}
            thread={current}
            customer={current.customer_id ? customers[current.customer_id] : null}
            title={label(current)}
            templates={templates}
            onBack={() => setOpen(null)}
            onChange={load}
            setError={setError}
          />
        )}
      </section>
    </div>
  );
}

function Thread({ thread, customer, title, templates, onBack, onChange }) {
  const sb = supabase();
  const [text, setText] = useState('');
  const [useTemplate, setUseTemplate] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const canWrite = windowOpen(thread.lastIn ?? thread.last_in_at);

  // Öppnad chatt räknas som läst.
  useEffect(() => {
    if (!thread.unread) return;
    sb.from('whatsapp_threads').upsert({ phone: thread.phone, read_at: new Date().toISOString() }, { onConflict: 'phone' }).then(onChange);
  }, [thread.phone, thread.unread]);

  useEffect(() => {
    const el = document.getElementById('wa-bottom');
    el?.scrollIntoView({ block: 'end' });
  }, [thread.messages.length]);

  async function send(e) {
    e.preventDefault();
    setError('');
    setBusy('send');
    try {
      await callFunction('whatsapp', { action: 'send', phone: thread.phone, text });
      setText('');
      await onChange();
    } catch (err) {
      setError(err.message);
    }
    setBusy('');
  }

  async function setAi(on) {
    setBusy('ai');
    await sb.from('whatsapp_threads').upsert({ phone: thread.phone, ai_off: !on, ...(on ? { ai_replies: 0, handoff_note: null } : {}) }, { onConflict: 'phone' });
    await onChange();
    setBusy('');
  }

  async function readWithAssistant() {
    setError('');
    setBusy('read');
    try {
      const draft = await readConversation({ name: title, phone: thread.phone, messages: thread.messages });
      location.href = `/admin/assistent?d=${draft.id}`;
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  }

  return (
    <>
      <div class="cp-head wa-thread-head">
        <button class="btn btn--ghost btn--sm wa-back" type="button" onClick={onBack}>← Chats</button>
        <div>
          <h3 class="cp-subhead" style="margin:0">{title}</h3>
          <small class="muted">
            {showPhone(thread.phone)}
            {customer ? ` · Customer${customer.whatsapp_marketing ? ', says yes to offers' : ''}` : ' · Not in the customer register'}
          </small>
        </div>
      </div>

      {thread.ai_off && thread.handoff_note && (
        <p class="msg msg--error" role="status">
          The AI handed this chat over to you: {thread.handoff_note}
        </p>
      )}

      <div class="as-chat wa-messages">
        {thread.messages.map((m) => (
          <p class={m.direction === 'out' ? 'is-out' : ''}>
            <small>
              {formatDateTime(m.created_at)}
              {m.direction === 'out' && (m.ai ? ' · AI' : m.auto_kind ? ' · Automatic' : m.broadcast_id ? ' · Broadcast' : m.template ? ' · Template' : '')}
              {m.direction === 'out' && m.status ? ` · ${TICK[m.status]}` : ''}
            </small>
            {m.body ?? `(${m.kind})`}
            {m.status === 'fel' && m.error && <small class="msg--error">{m.error}</small>}
          </p>
        ))}
        <span id="wa-bottom" />
      </div>

      <ErrorMsg error={error} />
      {canWrite && !useTemplate ? (
        <form class="wa-compose" onSubmit={send}>
          <label class="visually-hidden" for="wa-text">Message</label>
          <textarea id="wa-text" rows={3} maxLength={4000} required value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="Write a reply" />
          <div class="cp-actions">
            <button class="btn" type="submit" disabled={!!busy || !text.trim()}>{busy === 'send' ? 'Sending …' : 'Send'}</button>
            <button class="btn btn--ghost btn--sm" type="button" onClick={() => setUseTemplate(true)}>Use a template</button>
          </div>
        </form>
      ) : (
        <>
          {!canWrite && <p class="muted">The customer has not written in the last 24 hours. WhatsApp only allows an approved template until they answer.</p>}
          <TemplateSend phone={thread.phone} templates={templates} onSent={() => { setUseTemplate(false); onChange(); }} />
          {canWrite && <button class="btn btn--ghost btn--sm" type="button" onClick={() => setUseTemplate(false)}>Write freely instead</button>}
        </>
      )}

      <div class="cp-actions" style="margin-top:12px">
        {thread.ai_off ? (
          <button class="btn btn--ghost btn--sm" type="button" disabled={!!busy} onClick={() => setAi(true)}>Let the AI answer again</button>
        ) : (
          <button class="btn btn--ghost btn--sm" type="button" disabled={!!busy} onClick={() => setAi(false)}>Stop AI replies in this chat</button>
        )}
        <button class="btn btn--ghost btn--sm" type="button" disabled={!!busy} onClick={readWithAssistant}>
          {busy === 'read' ? 'Reading …' : 'Make a booking from this chat (Job assistant)'}
        </button>
      </div>
    </>
  );
}

/** Skicka en godkänd mall till ett nummer. Värdena för {{1}}, {{2}} … skrivs in för hand. */
function TemplateSend({ phone, templates, onSent }) {
  const usable = templates.filter((t) => !t.status || t.status === 'APPROVED');
  const [id, setId] = useState('');
  const [values, setValues] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = usable.find((x) => x.id === id);
  const n = t ? placeholders(t.body) : [];

  async function send(e) {
    e.preventDefault();
    setError('');
    if (!window.confirm(`Send the template "${t.name}" to ${showPhone(phone)}?`)) return;
    setBusy(true);
    try {
      await callFunction('whatsapp', { action: 'send', phone, template_id: t.id, values });
      setId('');
      setValues([]);
      onSent(phone);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  if (!usable.length) return <p class="muted">No approved templates yet. Add them under Templates.</p>;
  return (
    <form class="form-grid wa-compose" onSubmit={send}>
      <div class="field">
        <label for={`wa-tpl-${phone}`}>Template</label>
        <select id={`wa-tpl-${phone}`} value={id} onChange={(e) => { setId(e.currentTarget.value); setValues([]); }}>
          <option value="">Choose a template</option>
          {usable.map((x) => <option value={x.id}>{x.name} ({x.language})</option>)}
        </select>
      </div>
      {n.map((i) => (
        <div class="field">
          <label for={`wa-v-${i}`}>{`{{${i}}}`}</label>
          <input id={`wa-v-${i}`} type="text" required maxLength={1000} value={values[i - 1] ?? ''} onInput={(e) => { const v = [...values]; v[i - 1] = e.currentTarget.value; setValues(v); }} />
        </div>
      ))}
      {t && <p class="wa-preview">{fillTemplate(t.body, values)}</p>}
      <ErrorMsg error={error} />
      <div class="cp-actions">
        <button class="btn" type="submit" disabled={busy || !t}>{busy ? 'Sending …' : 'Send template'}</button>
      </div>
    </form>
  );
}

function NewChat({ templates, onSent, onCancel }) {
  const [phone, setPhone] = useState('');
  const p = waPhone(phone);
  return (
    <>
      <div class="cp-head">
        <h3 class="cp-subhead" style="margin:0">New chat</h3>
        <button class="btn btn--ghost btn--sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
      <p class="muted">WhatsApp only lets a company start a chat with an approved template. When the customer answers, you can write freely for 24 hours.</p>
      <div class="field">
        <label for="wa-new-phone">Mobile number</label>
        <input id="wa-new-phone" type="tel" inputmode="tel" autocomplete="off" placeholder="070 123 45 67" value={phone} onInput={(e) => setPhone(e.currentTarget.value)} style="max-width:260px" />
      </div>
      {p && <TemplateSend phone={p} templates={templates} onSent={() => onSent(p)} />}
    </>
  );
}
