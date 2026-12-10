// WhatsApp-inställningar: automatiska meddelanden, utskick, mallar, AI-svar och anslutning.
import { useEffect, useState } from 'preact/hooks';
import { supabase, callFunction, formatDateTime } from '../../lib/supabase.js';
import { ErrorMsg, copyText } from '../ui.jsx';
import { FIELDS, SUGGESTED, placeholders, fillTemplate, templateValues, showPhone, waPhone } from '../../../supabase/functions/whatsapp/messages.js';

const sample = {
  customer: { name: 'Anna Svensson', kind: 'private' },
  job: { starts_at: new Date(Date.now() + 2 * 864e5).setHours(8, 0, 0, 0), street: 'Storgatan 1', city: 'Eskilstuna', service: 'flyttstadning' },
  reviewUrl: 'https://g.page/r/…/review',
  portalUrl: 'https://tostadflytt.se/kund?k=…',
};
const AUTO_LABEL = { bokning: 'Booking confirmation', paminnelse: 'Reminder', omdome: 'Review request' };
const usable = (templates) => templates.filter((t) => !t.status || t.status === 'APPROVED');

function useSettings() {
  const sb = supabase();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  useEffect(() => {
    sb.from('company_settings').select('*').eq('id', 1).maybeSingle().then(({ data }) => setForm(data ?? {}));
  }, []);
  async function save(fields) {
    setError('');
    setInfo('');
    const { data, error: e } = await sb.from('company_settings').update(fields).eq('id', 1).select('*').maybeSingle();
    if (e || !data) return setError('Could not save the settings.');
    setForm(data);
    setInfo('Saved.');
  }
  return { form, setForm, save, error, info };
}

export function Automatic({ templates }) {
  const sb = supabase();
  const { form, setForm, save, error, info } = useSettings();
  const [preview, setPreview] = useState(null);
  const [log, setLog] = useState(null);
  const [busy, setBusy] = useState('');
  const [runError, setRunError] = useState('');

  const loadPreview = () => callFunction('whatsapp', { action: 'auto_preview' }).then((r) => setPreview(r.items), (e) => setRunError(e.message));
  const loadLog = () =>
    sb.from('whatsapp_messages').select('id, phone, body, status, error, auto_kind, created_at').not('auto_kind', 'is', null).order('created_at', { ascending: false }).limit(50).then(({ data }) => setLog(data ?? []));
  useEffect(() => {
    loadPreview();
    loadLog();
  }, []);

  if (!form) return <p class="muted">Loading …</p>;
  const set = (k) => (e) => setForm({ ...form, [k]: e.currentTarget.type === 'checkbox' ? e.currentTarget.checked : e.currentTarget.value || null });

  async function submit(e) {
    e.preventDefault();
    for (const [on, tpl, name] of [[form.wa_booking, form.wa_booking_template, 'booking confirmation'], [form.wa_reminder, form.wa_reminder_template, 'reminder'], [form.wa_review, form.wa_review_template, 'review request']]) {
      if (on && !tpl) return setRunError(`Choose a template for the ${name}.`);
    }
    setRunError('');
    await save({
      wa_booking: !!form.wa_booking,
      wa_booking_template: form.wa_booking_template || null,
      wa_reminder: !!form.wa_reminder,
      wa_reminder_template: form.wa_reminder_template || null,
      wa_reminder_hour: Number(form.wa_reminder_hour) || 18,
      wa_review: !!form.wa_review,
      wa_review_template: form.wa_review_template || null,
      wa_company_customers: !!form.wa_company_customers,
    });
    await loadPreview();
  }

  async function runNow() {
    if (!window.confirm('Send all messages that are ready now?')) return;
    setBusy('run');
    setRunError('');
    try {
      const r = await callFunction('whatsapp', { action: 'auto_run' });
      setRunError(r.skipped ? 'WhatsApp is not connected.' : r.failed ? `${r.sent} sent, ${r.failed} failed. See the log below.` : '');
      await Promise.all([loadPreview(), loadLog()]);
    } catch (e) {
      setRunError(e.message);
    }
    setBusy('');
  }

  const select = (key) => (
    <select value={form[key] ?? ''} onChange={set(key)} aria-label="Template">
      <option value="">Choose a template</option>
      {usable(templates).map((t) => <option value={t.id}>{t.name} ({t.language})</option>)}
    </select>
  );

  return (
    <>
      <p class="muted">
        Messages are sent automatically every 15 minutes when they are turned on here, only to private customers' mobile numbers (not partners like Just Move). Booking confirmations and review requests only go out for
        jobs booked or finished after you turn them on, and each message goes out at most once per job. WhatsApp requires a template approved by Meta for these.
      </p>
      <ErrorMsg error={error || runError} />
      {info && <p class="msg msg--ok" role="status">{info}</p>}
      <form class="cp-panel form-grid" onSubmit={submit} style="max-width:760px;margin-bottom:16px">
        <label class="cp-check"><input type="checkbox" checked={!!form.wa_booking} onChange={set('wa_booking')} /> <strong>Booking confirmation</strong> when a job is booked (one per series)</label>
        <div class="field">{select('wa_booking_template')}</div>
        <label class="cp-check"><input type="checkbox" checked={!!form.wa_reminder} onChange={set('wa_reminder')} /> <strong>Reminder</strong> the evening before the job</label>
        <div class="form-2">
          <div class="field">{select('wa_reminder_template')}</div>
          <div class="field">
            <label for="wa-hour">Send from</label>
            <select id="wa-hour" value={form.wa_reminder_hour ?? 18} onChange={set('wa_reminder_hour')}>
              {[16, 17, 18, 19, 20].map((h) => <option value={h}>{h}:00</option>)}
            </select>
          </div>
        </div>
        <label class="cp-check"><input type="checkbox" checked={!!form.wa_review} onChange={set('wa_review')} /> <strong>Review request</strong> the day after a job is done (at most once a year per customer)</label>
        <div class="field">{select('wa_review_template')}</div>
        <label class="cp-check"><input type="checkbox" checked={!!form.wa_company_customers} onChange={set('wa_company_customers')} /> Send to company customers too</label>
        <div class="cp-actions">
          <button class="btn" type="submit">Save</button>
        </div>
      </form>

      <section class="cp-panel" style="margin-bottom:16px">
        <div class="cp-head" style="margin-bottom:8px">
          <h3 class="cp-subhead" style="margin:0">Waiting to be sent</h3>
          <button class="btn btn--ghost btn--sm" type="button" disabled={!!busy || !preview?.some((i) => i.ready)} onClick={runNow}>{busy === 'run' ? 'Sending …' : 'Send ready ones now'}</button>
        </div>
        {!preview ? (
          <p class="muted">Loading …</p>
        ) : preview.length === 0 ? (
          <p class="muted">Nothing waiting.</p>
        ) : (
          <ul class="cp-list">
            {preview.map((i) => (
              <li class="cp-row cp-row--static">
                <span class="cp-row-top">
                  <strong>{i.kind} · {i.who}</strong>
                  <span class={`badge${i.ready ? ' badge--ny' : ' badge--muted'}`}>{i.ready ? 'Ready' : i.skip}</span>
                </span>
                <small>{i.when}{i.phone ? ` · ${showPhone(i.phone)}` : ''}</small>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="cp-panel">
        <h3 class="cp-subhead">Sent automatically</h3>
        {!log ? (
          <p class="muted">Loading …</p>
        ) : log.length === 0 ? (
          <p class="muted">Nothing sent yet.</p>
        ) : (
          <ul class="cp-list">
            {log.map((m) => (
              <li class="cp-row cp-row--static">
                <span class="cp-row-top">
                  <strong>{AUTO_LABEL[m.auto_kind]} · {showPhone(m.phone)}</strong>
                  <span>{formatDateTime(m.created_at)}</span>
                </span>
                <p style="white-space:pre-line;margin:4px 0">{m.body}</p>
                {m.status === 'fel' && <small class="msg msg--error">Failed: {m.error}</small>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Väljer vad som fyller varje {{n}} i en mall. allowed begränsar fälten (utskick har inget jobb). */
function FieldsEditor({ body, fields, onChange, allowed }) {
  const n = placeholders(body);
  const options = FIELDS.filter((f) => !allowed || allowed.includes(f.key));
  return n.map((i) => {
    const f = fields[i - 1] ?? {};
    const update = (next) => {
      const copy = [...fields];
      while (copy.length < i) copy.push({});
      copy[i - 1] = next;
      onChange(copy);
    };
    return (
      <div class="form-2">
        <div class="field">
          <label for={`fld-${i}`}>{`{{${i}}}`} is</label>
          <select id={`fld-${i}`} value={f.key ?? ''} onChange={(e) => update({ key: e.currentTarget.value, text: f.text ?? '' })}>
            <option value="">Choose</option>
            {options.map((o) => <option value={o.key}>{o.label}</option>)}
          </select>
        </div>
        {f.key === 'text' && (
          <div class="field">
            <label for={`fld-t-${i}`}>Text</label>
            <input id={`fld-t-${i}`} type="text" maxLength={900} value={f.text ?? ''} onInput={(e) => update({ key: 'text', text: e.currentTarget.value })} />
          </div>
        )}
      </div>
    );
  });
}

export function Broadcasts({ templates }) {
  const sb = supabase();
  const [customers, setCustomers] = useState(null);
  const [history, setHistory] = useState(null);
  const [id, setId] = useState('');
  const [fields, setFields] = useState([]);
  const [chosen, setChosen] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const t = usable(templates).find((x) => x.id === id);

  const loadHistory = () => sb.from('whatsapp_broadcasts').select('*').order('created_at', { ascending: false }).limit(20).then(({ data }) => setHistory(data ?? []));
  useEffect(() => {
    sb.from('customers').select('id, name, kind, phone, city').eq('whatsapp_marketing', true).order('name').limit(2000).then(({ data }) => {
      const ok = (data ?? []).filter((c) => waPhone(c.phone));
      setCustomers(ok);
      setChosen(new Set(ok.map((c) => c.id)));
    });
    loadHistory();
  }, []);

  function pickTemplate(value) {
    setId(value);
    const tpl = templates.find((x) => x.id === value);
    setFields(tpl?.fields?.length ? tpl.fields.map((f) => (['namn', 'text'].includes(f.key) ? f : { key: 'text', text: '' })) : []);
  }

  const missing = t ? placeholders(t.body).filter((i) => !fields[i - 1]?.key || (fields[i - 1].key === 'text' && !fields[i - 1].text?.trim())) : [];

  async function send(e) {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!window.confirm(`Send "${t.name}" to ${chosen.size} customers? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const r = await callFunction('whatsapp', { action: 'broadcast', template_id: t.id, fields, customer_ids: [...chosen] });
      setInfo(`Sending to ${r.total} customers. It takes a minute or two.${r.left_out ? ` ${r.left_out} left out (no yes or no mobile number).` : ''}`);
      setTimeout(loadHistory, 3000);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  const first = customers?.find((c) => chosen.has(c.id));
  return (
    <>
      <p class="muted">
        Broadcasts only go to customers who have said yes to offers on WhatsApp (tick the box on the customer under Customers). Every offer must tell the customer how to say no; customers who answer STOPP
        are taken off automatically. Meta charges per marketing message.
      </p>
      <ErrorMsg error={error} />
      {info && <p class="msg msg--ok" role="status">{info}</p>}
      <form class="cp-panel form-grid" onSubmit={send} style="max-width:760px;margin-bottom:16px">
        <div class="field">
          <label for="bc-tpl">Template</label>
          <select id="bc-tpl" value={id} onChange={(e) => pickTemplate(e.currentTarget.value)}>
            <option value="">Choose a template</option>
            {usable(templates).map((x) => <option value={x.id}>{x.name} ({x.language}{x.category ? `, ${x.category.toLowerCase()}` : ''})</option>)}
          </select>
        </div>
        {t && <FieldsEditor body={t.body} fields={fields} onChange={setFields} allowed={['namn', 'text']} />}
        {t && first && <p class="wa-preview">{fillTemplate(t.body, templateValues(t.body, fields, { customer: first }))}</p>}
        <div class="field">
          <span class="lbl">Customers ({chosen.size} of {customers?.length ?? 0})</span>
          {!customers ? (
            <p class="muted">Loading …</p>
          ) : customers.length === 0 ? (
            <p class="muted">No customers have said yes to offers on WhatsApp yet.</p>
          ) : (
            <>
              <div class="cp-actions" style="margin:0 0 6px">
                <button class="btn btn--ghost btn--sm" type="button" onClick={() => setChosen(new Set(customers.map((c) => c.id)))}>All</button>
                <button class="btn btn--ghost btn--sm" type="button" onClick={() => setChosen(new Set())}>None</button>
              </div>
              <div class="wa-pick">
                {customers.map((c) => (
                  <label class="cp-check">
                    <input type="checkbox" checked={chosen.has(c.id)} onChange={(e) => { const s = new Set(chosen); e.currentTarget.checked ? s.add(c.id) : s.delete(c.id); setChosen(s); }} /> {c.name}
                    <small class="muted"> {showPhone(waPhone(c.phone))}{c.city ? ` · ${c.city}` : ''}</small>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
        {missing.length > 0 && <p class="muted">Choose what fills {missing.map((i) => `{{${i}}}`).join(', ')}.</p>}
        <div class="cp-actions">
          <button class="btn" type="submit" disabled={busy || !t || !chosen.size || missing.length > 0}>{busy ? 'Starting …' : `Send to ${chosen.size}`}</button>
        </div>
      </form>

      <section class="cp-panel">
        <h3 class="cp-subhead">Earlier broadcasts</h3>
        {!history ? (
          <p class="muted">Loading …</p>
        ) : history.length === 0 ? (
          <p class="muted">None yet.</p>
        ) : (
          <ul class="cp-list">
            {history.map((b) => (
              <li class="cp-row cp-row--static">
                <span class="cp-row-top">
                  <strong>{b.template_name}</strong>
                  <span>{formatDateTime(b.created_at)}</span>
                </span>
                <small>{b.sent} sent{b.failed ? `, ${b.failed} failed` : ''} of {b.total}{b.status === 'skickas' ? ' · sending …' : ''}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export function TemplateForm({ template, onDone }) {
  const sb = supabase();
  const suggestion = SUGGESTED.find((s) => s.name === template.name);
  const [form, setForm] = useState({
    name: template.name ?? '',
    language: template.language ?? 'sv',
    body: template.body ?? '',
    fields: template.fields?.length ? template.fields : (suggestion?.fields ?? []),
  });
  const [error, setError] = useState('');
  const synced = !!template.synced_at;

  async function save(e) {
    e.preventDefault();
    setError('');
    const values = { name: form.name.trim(), language: form.language.trim(), body: form.body.trim(), fields: form.fields.slice(0, placeholders(form.body).at(-1) ?? 0) };
    if (!/^[a-z0-9_]+$/.test(values.name)) return setError('The name is the template name in Meta: small letters, digits and _ only.');
    const q = template.id ? sb.from('whatsapp_templates').update(values).eq('id', template.id) : sb.from('whatsapp_templates').insert(values);
    const { error: err } = await q;
    if (err) return setError('Could not save the template. Is the name and language already added?');
    onDone();
  }

  return (
    <form class="form-grid wa-tpl-form" onSubmit={save}>
      {!synced && (
        <div class="form-2">
          <div class="field">
            <label for="tpl-name">Name in Meta</label>
            <input id="tpl-name" type="text" required maxLength={512} value={form.name} onInput={(e) => setForm({ ...form, name: e.currentTarget.value })} />
          </div>
          <div class="field">
            <label for="tpl-lang">Language code</label>
            <input id="tpl-lang" type="text" required maxLength={6} value={form.language} onInput={(e) => setForm({ ...form, language: e.currentTarget.value })} />
          </div>
        </div>
      )}
      {!synced && (
        <div class="field">
          <label for="tpl-body">Text, exactly as approved in Meta</label>
          <textarea id="tpl-body" rows={4} maxLength={1024} required value={form.body} onInput={(e) => setForm({ ...form, body: e.currentTarget.value })} />
        </div>
      )}
      <FieldsEditor body={form.body} fields={form.fields} onChange={(fields) => setForm({ ...form, fields })} />
      {form.body && <p class="wa-preview">{fillTemplate(form.body, templateValues(form.body, form.fields, sample))}</p>}
      <ErrorMsg error={error} />
      <div class="cp-actions">
        <button class="btn btn--sm" type="submit">Save</button>
        <button class="btn btn--ghost btn--sm" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

export function Templates({ templates, reload, status }) {
  const sb = supabase();
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  async function sync() {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const r = await callFunction('whatsapp', { action: 'sync_templates' });
      setInfo(`${r.saved} templates fetched.${r.skipped.length ? ` Left out (images, video or variables outside the text are not supported): ${r.skipped.join(', ')}.` : ''}`);
      await reload();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  async function remove(t) {
    if (!window.confirm(`Remove "${t.name}" from this list? It stays in Meta.`)) return;
    const { error: e } = await sb.from('whatsapp_templates').delete().eq('id', t.id);
    if (e) return setError('Could not remove the template.');
    await reload();
  }

  return (
    <>
      <p class="muted">
        WhatsApp only lets a company start a chat, or write after 24 hours of silence, with a template that Meta has approved. Create the templates in WhatsApp Manager (Meta Business Suite → WhatsApp
        Manager → Message templates), then fetch them here and choose what fills {'{{1}}'}, {'{{2}}'} and so on.
      </p>
      <ErrorMsg error={error} />
      {info && <p class="msg msg--ok" role="status">{info}</p>}
      <div class="cp-actions" style="margin-bottom:12px">
        <button class="btn" type="button" disabled={busy || !status?.can_sync} onClick={sync}>{busy ? 'Fetching …' : 'Fetch templates from Meta'}</button>
        <button class="btn btn--ghost" type="button" onClick={() => setEditing({})}>Add by hand</button>
        {status && !status.can_sync && <small class="muted">Fetching needs WHATSAPP_WABA_ID (see AI replies and setup).</small>}
      </div>
      {editing && !editing.id && (
        <section class="cp-panel" style="margin-bottom:16px">
          <TemplateForm template={editing} onDone={() => { setEditing(null); reload(); }} />
        </section>
      )}

      <section class="cp-panel" style="margin-bottom:16px">
        <h3 class="cp-subhead">Your templates</h3>
        {!templates ? (
          <p class="muted">Loading …</p>
        ) : templates.length === 0 ? (
          <p class="muted">No templates yet.</p>
        ) : (
          <ul class="cp-list">
            {templates.map((t) => (
              <li class="cp-row cp-row--static">
                <span class="cp-row-top">
                  <strong>{t.name} <small class="muted">({t.language}{t.category ? `, ${t.category.toLowerCase()}` : ''})</small></strong>
                  <span class={`badge${!t.status || t.status === 'APPROVED' ? '' : ' badge--muted'}`}>{t.status ? t.status.toLowerCase() : 'added by hand'}</span>
                </span>
                {editing?.id === t.id ? (
                  <TemplateForm template={t} onDone={() => { setEditing(null); reload(); }} />
                ) : (
                  <>
                    <p style="white-space:pre-line;margin:4px 0">{t.body}</p>
                    {placeholders(t.body).length > 0 && (
                      <small class="muted">
                        {placeholders(t.body).map((i) => `{{${i}}} = ${FIELDS.find((f) => f.key === t.fields?.[i - 1]?.key)?.label ?? 'not chosen'}`).join(' · ')}
                      </small>
                    )}
                    <span class="cp-actions" style="margin:6px 0 0">
                      <button class="btn btn--ghost btn--sm" type="button" onClick={() => setEditing(t)}>Choose fields</button>
                      <button class="btn btn--ghost btn--sm" type="button" onClick={() => remove(t)}>Remove</button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="cp-panel">
        <h3 class="cp-subhead">Suggested templates to create in Meta</h3>
        <p class="muted" style="margin-top:0">Copy the name and text into WhatsApp Manager, language Swedish. When you fetch them here, the fields are chosen for you.</p>
        <ul class="cp-list">
          {SUGGESTED.map((s) => (
            <li class="cp-row cp-row--static">
              <span class="cp-row-top">
                <strong>{s.use}</strong>
                <span class="badge badge--muted">{s.category.toLowerCase()}</span>
              </span>
              <small>Name: <code>{s.name}</code> <button class="st-link" type="button" onClick={() => copyText(s.name)}>Copy</button></small>
              <p style="white-space:pre-line;margin:4px 0">{s.body} <button class="st-link" type="button" onClick={() => copyText(s.body)}>Copy</button></p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function AiAndSetup({ status }) {
  const { form, setForm, save, error, info } = useSettings();
  const [copied, setCopied] = useState('');
  const copy = async (key, value) => setCopied((await copyText(value)) ? key : '');
  if (!form) return <p class="muted">Loading …</p>;

  async function submit(e) {
    e.preventDefault();
    await save({ wa_ai_reply: !!form.wa_ai_reply, wa_ai_max: Math.min(20, Math.max(1, Number(form.wa_ai_max) || 4)), wa_ai_facts: String(form.wa_ai_facts ?? '').slice(0, 8000) });
  }
  const yes = (v) => (v ? 'Added' : 'Missing');

  return (
    <>
      <ErrorMsg error={error} />
      {info && <p class="msg msg--ok" role="status">{info}</p>}
      <form class="cp-panel form-grid" onSubmit={submit} style="max-width:760px;margin-bottom:16px">
        <h3 class="cp-subhead">AI replies to customers</h3>
        <p class="muted" style="margin-top:0">
          When this is on, the AI answers customers' questions on WhatsApp using the prices, services, areas and answers on the website, plus what you write below. It never books, changes or promises
          anything. When a customer wants to book or change something, complains, or asks something it is not sure about, it says a colleague will get back to them, stops answering in that chat and
          sends you a notification. It also stays quiet for 12 hours in a chat where you have written yourself. Personal identity numbers are removed before the AI reads anything.
        </p>
        <label class="cp-check"><input type="checkbox" checked={!!form.wa_ai_reply} onChange={(e) => setForm({ ...form, wa_ai_reply: e.currentTarget.checked })} /> <strong>Let the AI answer customers</strong></label>
        <div class="field">
          <label for="wa-max">Most AI replies per chat before it hands over to you</label>
          <input id="wa-max" type="number" min={1} max={20} value={form.wa_ai_max ?? 4} onInput={(e) => setForm({ ...form, wa_ai_max: e.currentTarget.value })} style="max-width:120px" />
        </div>
        <div class="field">
          <label for="wa-facts">Extra facts for the AI (optional)</label>
          <textarea id="wa-facts" rows={6} maxLength={8000} value={form.wa_ai_facts ?? ''} onInput={(e) => setForm({ ...form, wa_ai_facts: e.currentTarget.value })} placeholder="For example: We are fully booked 20 to 31 December. Key handover: leave the key in the key box or with the caretaker." />
          <small class="hint">Write anything that is not on the website, or that is different right now. This wins over the website.</small>
        </div>
        <div class="cp-actions"><button class="btn" type="submit">Save</button></div>
      </form>

      <section class="cp-panel" style="max-width:760px">
        <h3 class="cp-subhead">Connect the company number</h3>
        <ol class="wa-steps">
          <li>In <a href="https://business.facebook.com" target="_blank" rel="noopener">Meta Business Suite</a>, add WhatsApp to the business and register the number 072 222 88 00 (or another number). Meta verifies the business.</li>
          <li>Create an app at developers.facebook.com with the WhatsApp product. Under WhatsApp → Configuration, set the webhook URL and verify token below, and subscribe to <strong>messages</strong>.</li>
          <li>In Supabase, open the project, then Edge Functions → Secrets, and add <code>WHATSAPP_TOKEN</code> (a permanent system user token), <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_WABA_ID</code> and <code>WHATSAPP_APP_SECRET</code>. With 360dialog instead, add only <code>WHATSAPP_D360_KEY</code> and use the second webhook URL.</li>
        </ol>
        {!status ? (
          <p class="muted">Loading …</p>
        ) : (
          <dl class="cp-dl">
            <dt>Connected</dt><dd>{status.connected ? `Yes (${status.provider === '360dialog' ? '360dialog' : 'Meta'})` : 'No'}</dd>
            <dt>Webhook URL</dt>
            <dd><code style="word-break:break-all">{status.webhook_url}</code> <button class="st-link" type="button" onClick={() => copy('url', status.webhook_url)}>{copied === 'url' ? 'Copied' : 'Copy'}</button></dd>
            <dt>Verify token</dt>
            <dd><code>{status.verify_token}</code> <button class="st-link" type="button" onClick={() => copy('token', status.verify_token)}>{copied === 'token' ? 'Copied' : 'Copy'}</button></dd>
            <dt>Webhook URL (360dialog)</dt>
            <dd><code style="word-break:break-all">{status.webhook_url_with_key}</code> <button class="st-link" type="button" onClick={() => copy('key', status.webhook_url_with_key)}>{copied === 'key' ? 'Copied' : 'Copy'}</button></dd>
            <dt>App secret</dt><dd>{yes(status.app_secret)}</dd>
            <dt>Fetch templates</dt><dd>{status.can_sync ? 'Ready' : 'Needs WHATSAPP_WABA_ID'}</dd>
            <dt>AI key</dt><dd>{yes(status.ai_key)}</dd>
          </dl>
        )}
        <p class="muted">Staff and admins are recognised by the mobile number under Staff. Their messages go to the Job assistant, not to the chats here.</p>
      </section>
    </>
  );
}
