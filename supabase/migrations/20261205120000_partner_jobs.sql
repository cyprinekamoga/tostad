-- Partnerföretag (t.ex. Just Move) klistrar in sina uppdrag på sin kundsida (/kund). Jobbassistenten läser texten,
-- tydliga nya bokningar läggs in i planeringen direkt och resten väntar på godkännande under Job assistant.
alter table public.customers add column partner boolean not null default false;
comment on column public.customers.partner is 'Partnerföretag som får klistra in nya uppdrag på sin kundsida.';

alter table public.assistant_drafts drop constraint assistant_drafts_source_check;
alter table public.assistant_drafts add constraint assistant_drafts_source_check check (source in ('paste', 'whatsapp', 'partner'));
alter table public.assistant_drafts add column customer_id uuid references public.customers (id) on delete set null;
create index assistant_drafts_customer_idx on public.assistant_drafts (customer_id);
