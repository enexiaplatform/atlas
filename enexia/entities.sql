-- Opt in only on an isolated Memoire issuer after administration.sql.
-- A Memoire personal data owner maps to exactly one organization. A second
-- SAML membership alone never carries the personal data set into another org.
begin;
create table enexia_private.entity_owners (
  org_id uuid not null, user_id uuid primary key, unique(org_id,user_id),
  foreign key(org_id,user_id) references enexia_private.entitlements on delete cascade
);
create table enexia_private.entity_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, user_id uuid not null, provider_id uuid not null,
  workflow_id text not null default 'enexia.entities.v1' check(workflow_id='enexia.entities.v1'),
  workspace_id uuid not null,
  document_app text not null check(document_app='atlas'),
  document_kind text not null check(document_kind='document'),
  document_id uuid not null, document_version integer not null check(document_version>0),
  record_app text not null check(record_app='memoire'),
  record_kind text not null check(record_kind in ('account','contact','stakeholder','opportunity','knowledge')),
  record_ref text not null check(record_ref ~ '^[0-9a-f]{64}$'),
  relation text not null check(relation in ('related','supports','contradicts')),
  created_at timestamptz not null default clock_timestamp(),
  foreign key(org_id,user_id) references enexia_private.entity_owners(org_id,user_id) on delete cascade,
  foreign key(org_id,provider_id,workflow_id,workspace_id) references enexia_private.routes on delete cascade,
  unique(org_id,user_id,workspace_id,document_app,document_kind,document_id,document_version,
    record_app,record_kind,record_ref,relation)
);
alter table enexia_private.entity_owners enable row level security;
alter table enexia_private.entity_links enable row level security;
revoke all on enexia_private.entity_owners,enexia_private.entity_links from public,anon,authenticated,service_role;

-- The owner is resolved by the issuer. Only the local adapter can search
-- candidates. The projection changes on edit, including note-body edits.
-- No business field, title or source record ID is copied into the edge.
create function enexia_private.entity_catalog(tenant uuid, person uuid, filter_kind text)
returns table(kind text, ref text, label text)
language sql stable security definer set search_path='' set timezone='UTC' as $$
  with records(kind,key,label,stamp) as (
    select 'account',a.id::text,coalesce(nullif(a.account_name,''),a.name),a.updated_at::text
      from public.accounts a where a.user_id=person and a.status<>'archived'
    union all
    select 'contact',c.id::text,c.name,c.updated_at::text from public.contacts c where c.user_id=person
    union all
    select 'stakeholder',s.id::text,s.name,s.updated_at::text from public.stakeholders s where s.user_id=person
    union all
    select 'opportunity',o.id::text,coalesce(nullif(o.opportunity_name,''),o.title),o.updated_at::text
      from public.opportunities o where o.user_id=person and lower(coalesce(o.status,''))<>'archived'
    union all
    select 'knowledge',n.id,n.payload->>'title',encode(sha256(convert_to(n.payload::text,'UTF8')),'hex')
      from public.knowledge_notes n where n.user_id=person and n.payload->>'kind'='note'
        and n.payload->>'source' is distinct from 'demo' and n.payload->>'isSample' is distinct from 'true'
        and n.payload->>'__deleted' is distinct from 'true'
  )
  select r.kind,encode(sha256(convert_to(jsonb_build_array(tenant,person,'memoire',r.kind,r.key,r.label,r.stamp)::text,
      'UTF8')),'hex'), r.label
  from records r
  where (filter_kind is null or r.kind=filter_kind) and length(r.label) between 1 and 160
    and btrim(r.label)<>'' and r.label !~ '[[:cntrl:]]'
    and exists(select 1 from enexia_private.entity_owners b where b.org_id=tenant and b.user_id=person)
$$;
revoke all on function enexia_private.entity_catalog(uuid,uuid,text) from public,anon,authenticated,service_role;

-- Called only by enexia_control, after host authentication and a live policy check.
create function enexia_private.entity_command(tenant uuid, provider uuid, person uuid, client text, input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  space_id uuid := (input->>'workspaceId')::uuid;
  asset uuid := (input#>>'{document,id}')::uuid;
  release_no integer := (input#>>'{document,version}')::integer;
  action_name text := input->>'action';
  record_type text := input#>>'{record,kind}';
  selected_ref text := input#>>'{record,ref}';
  edge_type text := input->>'relation';
  term text;
  result jsonb;
begin
  if client not in ('memoire','atlas') or input->>'schema' is distinct from 'enexia.entities.v1'
     or input#>>'{document,app}' is distinct from 'atlas'
     or input#>>'{document,kind}' is distinct from 'document'
     or asset is null or release_no is null or release_no<1 or action_name is null
     or (client='atlas' and action_name not in ('list','remove')) then
    raise exception 'Entity unavailable' using errcode='42501';
  end if;
  perform 1 from enexia_private.entity_owners b join enexia_private.routes r using(org_id)
    where b.org_id=tenant and b.user_id=person and r.workspace_id=space_id
      and r.provider_id=provider and r.workflow_id='enexia.entities.v1' for share of b,r;
  if not found then raise exception 'Entity unavailable' using errcode='42501'; end if;

  if action_name='find' then
    term := enexia_private.fold_title(input->>'query');
    if term is null or length(term) not between 2 and 96 or input->>'kind' is null then
      raise exception 'Query unavailable' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(to_jsonb(v) order by v.label,v.ref),'[]') into result from (
      select 'memoire'::text as app,c.kind,c.ref,c.label
        from enexia_private.entity_catalog(tenant,person,input->>'kind') c
        where strpos(enexia_private.fold_title(c.label),term)>0 order by c.label,c.ref limit 8
    ) v;
    return jsonb_build_object('schema','enexia.entities.v1','items',result);
  end if;
  if action_name in ('attach','remove') then
    perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(tenant,person,space_id,asset,release_no)::text,9));
  end if;
  if action_name='attach' then
    if input#>>'{record,app}' is distinct from 'memoire' or record_type is null or not exists(
      select 1 from enexia_private.entity_catalog(tenant,person,record_type) c where c.ref=selected_ref
    ) then raise exception 'Entity unavailable' using errcode='42501'; end if;
    insert into enexia_private.entity_links(org_id,user_id,provider_id,workspace_id,document_app,
      document_kind,document_id,document_version,record_app,record_kind,record_ref,relation)
      values(tenant,person,provider,space_id,'atlas','document',asset,release_no,'memoire',record_type,selected_ref,edge_type)
      on conflict do nothing;
  elsif action_name='remove' then
    delete from enexia_private.entity_links l where l.org_id=tenant and l.workspace_id=space_id
      and l.user_id=person and l.document_id=asset and l.document_version=release_no
      and l.id=(input->>'linkId')::uuid;
  elsif action_name<>'list' then raise exception 'Operation unavailable' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'app',l.record_app,'kind',l.record_kind,
    'relation',l.relation,'label',c.label) order by l.created_at,l.id),'[]') into result
    from enexia_private.entity_links l left join enexia_private.entity_catalog(tenant,person,null) c
      on c.kind=l.record_kind and c.ref=l.record_ref
    where l.org_id=tenant and l.user_id=person and l.workspace_id=space_id
      and l.document_id=asset and l.document_version=release_no;
  if jsonb_array_length(result)>20 then raise exception 'Link limit reached' using errcode='PT409'; end if;
  return jsonb_build_object('schema','enexia.entities.v1','items',result);
end;
$$;
revoke all on function enexia_private.entity_command(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
commit;
