-- WhatsApp i administrationen: chattar med kunder, mallar från Meta, automatiska meddelanden, utskick och AI-svar.
-- Allt automatiskt är avstängt tills en administratör slår på det.

-- Meddelanden: kund, leveransstatus, vem eller vad som skickade och varför.
alter table public.whatsapp_messages
  add column customer_id uuid references public.customers (id) on delete set null,
  add column status text check (status in ('skickat', 'levererat', 'last', 'fel')),
  add column error text check (char_length(error) <= 500),
  add column template text check (char_length(template) <= 512),
  add column ai boolean not null default false,
  add column sent_by uuid references public.profiles (id) on delete set null,
  add column job_id uuid references public.jobs (id) on delete set null,
  add column auto_kind text check (auto_kind in ('bokning', 'paminnelse', 'omdome')),
  add column broadcast_id uuid;
create index whatsapp_messages_customer_idx on public.whatsapp_messages (customer_id);
create index whatsapp_messages_sent_by_idx on public.whatsapp_messages (sent_by);
create index whatsapp_messages_job_idx on public.whatsapp_messages (job_id);
create index whatsapp_messages_broadcast_idx on public.whatsapp_messages (broadcast_id);
-- Varje automatiskt meddelande skickas högst en gång per jobb, även om det misslyckades.
create unique index whatsapp_messages_auto_once on public.whatsapp_messages (auto_kind, job_id) where auto_kind is not null;

-- En tråd per nummer: kund, läst, och om AI:n får svara.
create table public.whatsapp_threads (
  phone text primary key check (phone ~ '^\d{8,15}$'),
  customer_id uuid references public.customers (id) on delete set null,
  name text check (char_length(name) <= 200),
  last_in_at timestamptz,
  last_at timestamptz not null default now(),
  read_at timestamptz,
  ai_off boolean not null default false,
  ai_replies int not null default 0,
  handoff_note text check (char_length(handoff_note) <= 1000),
  updated_at timestamptz not null default now()
);
create index whatsapp_threads_customer_idx on public.whatsapp_threads (customer_id);
create index whatsapp_threads_last_idx on public.whatsapp_threads (last_at desc);

-- Mallar som Meta har godkänt. fields säger vad som fyller {{1}}, {{2}} … (se FIELDS i whatsapp/messages.js).
create table public.whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name ~ '^[a-z0-9_]{1,512}$'),
  language text not null default 'sv' check (language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
  category text,
  status text,
  body text not null check (char_length(body) <= 1024),
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array'),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (name, language)
);

-- Utskick till många kunder med en mall.
create table public.whatsapp_broadcasts (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.whatsapp_templates (id) on delete set null,
  template_name text not null,
  fields jsonb not null default '[]'::jsonb,
  total int not null default 0,
  sent int not null default 0,
  failed int not null default 0,
  status text not null default 'skickas' check (status in ('skickas', 'klar')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index whatsapp_broadcasts_template_idx on public.whatsapp_broadcasts (template_id);
create index whatsapp_broadcasts_created_by_idx on public.whatsapp_broadcasts (created_by);
alter table public.whatsapp_messages
  add constraint whatsapp_messages_broadcast_fk foreign key (broadcast_id) references public.whatsapp_broadcasts (id) on delete set null;

-- Utskick går bara till kunder som har sagt ja. Svarar kunden STOPP tas ja:et bort.
alter table public.customers add column whatsapp_marketing boolean not null default false;

-- Inställningar. Varje automatiskt meddelande gäller bara jobb efter att det slogs på (…_at).
alter table public.company_settings
  add column wa_booking boolean not null default false,
  add column wa_booking_at timestamptz,
  add column wa_booking_template uuid references public.whatsapp_templates (id) on delete set null,
  add column wa_reminder boolean not null default false,
  add column wa_reminder_template uuid references public.whatsapp_templates (id) on delete set null,
  add column wa_reminder_hour int not null default 18 check (wa_reminder_hour between 8 and 21),
  add column wa_review boolean not null default false,
  add column wa_review_at timestamptz,
  add column wa_review_template uuid references public.whatsapp_templates (id) on delete set null,
  add column wa_company_customers boolean not null default false,
  add column wa_ai_reply boolean not null default false,
  add column wa_ai_max int not null default 4 check (wa_ai_max between 1 and 20),
  add column wa_ai_facts text not null default '' check (char_length(wa_ai_facts) <= 8000);

create function private.wa_enabled_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.wa_booking and (tg_op = 'INSERT' or not old.wa_booking) then new.wa_booking_at := now(); end if;
  if new.wa_review and (tg_op = 'INSERT' or not old.wa_review) then new.wa_review_at := now(); end if;
  return new;
end;
$$;
create trigger company_settings_wa_enabled before insert or update of wa_booking, wa_review on public.company_settings
  for each row execute function private.wa_enabled_at();

alter table public.whatsapp_threads enable row level security;
alter table public.whatsapp_templates enable row level security;
alter table public.whatsapp_broadcasts enable row level security;
revoke all on public.whatsapp_threads, public.whatsapp_templates, public.whatsapp_broadcasts from anon;
create policy "Administratör hanterar WhatsApp-trådar" on public.whatsapp_threads
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Administratör hanterar WhatsApp-mallar" on public.whatsapp_templates
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Administratör läser WhatsApp-utskick" on public.whatsapp_broadcasts
  for select to authenticated using ((select private.is_admin()));

-- Automatiska meddelanden körs en gång i kvarten.
select cron.schedule(
  'whatsapp-var-15-minut',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://jrvmqilzegerihdjswzc.supabase.co/functions/v1/whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'sms_cron_token')),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
