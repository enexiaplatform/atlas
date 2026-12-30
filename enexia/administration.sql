-- One installation per isolated Enexia issuer, after the Phase 4 directory.
-- No default owners, memberships, active users or client keys are created.
begin;
create table enexia_private.policies (
  org_id uuid primary key references enexia_private.organizations on delete cascade,
  canonical_id uuid unique not null,
  label text not null check(length(btrim(label)) between 1 and 80),
  revision integer not null default 1,
  apps text[] not null default array['memoire','atlas'],
  features text[] not null default '{}',
  pause_connections boolean not null default false,
  restrict_ai boolean not null default false,
  reviewed_revision integer, reviewed_at timestamptz, reviewed_scope text
);
create table enexia_private.policy_clients (
  org_id uuid references enexia_private.policies on delete cascade,
  app text not null check(app in ('memoire','atlas')),
  digest bytea unique not null check(octet_length(digest)=32),
  primary key(org_id,app)
);
create table enexia_private.departments (
  org_id uuid references enexia_private.policies on delete cascade,
  id uuid default gen_random_uuid(), label text not null check(length(btrim(label)) between 1 and 80),
  primary key(org_id,id), unique(org_id,label)
);
create table enexia_private.entitlements (
  org_id uuid references enexia_private.policies on delete cascade,
  user_id uuid not null,
  role text not null check(role in ('owner','admin','auditor','member')),
  active boolean not null default false, department uuid,
  apps text[] not null default '{}', connected boolean not null default false,
  primary key(org_id,user_id),
  foreign key(org_id,department) references enexia_private.departments,
  foreign key(org_id,user_id) references public.organization_memberships(org_id,user_id) on delete cascade
);
create table enexia_private.policy_sessions (
  org_id uuid, user_id uuid, ticket bytea primary key, expires_at timestamptz not null,
  foreign key(org_id,user_id) references enexia_private.entitlements on delete cascade
);
-- One bounded budget per member across hosts. Never retain prompts or answers.
create table enexia_private.copilot_usage (
  org_id uuid, user_id uuid, utc_day date not null, minute_start timestamptz not null,
  daily int not null check(daily between 1 and 30),
  burst int not null check(burst between 1 and 6),
  primary key(org_id,user_id),
  foreign key(org_id,user_id) references enexia_private.entitlements on delete cascade
);
alter table enexia_private.copilot_usage enable row level security;
create table enexia_private.policy_log (
  org_id uuid references enexia_private.policies on delete cascade,
  revision int not null, changed_at timestamptz not null default clock_timestamp(),
  actor uuid not null, app text not null, operation text not null, target text not null,
  previous jsonb, updated jsonb, primary key(org_id,revision)
);
alter table enexia_private.policies enable row level security;
alter table enexia_private.policy_clients enable row level security;
alter table enexia_private.departments enable row level security;
alter table enexia_private.entitlements enable row level security;
alter table enexia_private.policy_sessions enable row level security;
alter table enexia_private.policy_log enable row level security;
revoke all on all tables in schema enexia_private from public,anon,authenticated,service_role;

-- A routing hint can only select an entry in the public SSO directory.
-- It carries no login, entitlement, URL or grant. Only the latest launch for
-- a member and destination remains pending. Directory removal cascades.
create table enexia_private.launches (
  org_id uuid, user_id uuid, source_app text not null, target_app text not null,
  hint uuid unique not null default gen_random_uuid(), revision integer not null,
  expires_at timestamptz not null,
  primary key(org_id,user_id,target_app),
  foreign key(org_id,user_id) references enexia_private.entitlements on delete cascade
);
alter table enexia_private.launches enable row level security;
revoke all on enexia_private.launches from public, anon, authenticated, service_role;

-- Bind an owner review to the actual directory and configured grants.
-- No email addresses, credentials, prompts or raw roster are stored in the receipt.
create function enexia_private.review_scope(tenant uuid)
returns text language sql stable set search_path='' as $$
  select encode(sha256(convert_to(jsonb_build_array(
    p.canonical_id,p.apps,p.features,p.pause_connections,p.restrict_ai,
    (select jsonb_agg(jsonb_build_array(m.user_id,e.role,e.active,e.department,e.apps,e.connected)
       order by m.user_id)
     from public.organization_memberships m left join enexia_private.entitlements e using(org_id,user_id)
     where m.org_id=p.org_id and btrim(m.role::text)<>'')
  )::text,'UTF8')),'hex') from enexia_private.policies p where p.org_id=tenant
$$;
revoke all on function enexia_private.review_scope(uuid) from public,anon,authenticated,service_role;

-- Resolve live membership on every request. An organization grant is an upper
-- bound and never creates an underlying workspace role.
create function enexia_private.authority(tenant uuid, person uuid, client text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',e.role,'organization',p.label,'revision',p.revision,
    'features',case when not p.pause_connections and e.connected and p.apps @> array['memoire','atlas']
        and e.apps @> array['memoire','atlas'] then
          case when p.restrict_ai then array_remove(array_remove(p.features,'generation'),'agents')
               else p.features end
        else '{}'::text[] end)
  from enexia_private.policies p
  join enexia_private.entitlements e on e.org_id=p.org_id
  join public.organization_memberships m on m.org_id=e.org_id and m.user_id=e.user_id
  where p.org_id=tenant and e.user_id=person and e.active and btrim(m.role::text)<>''
    and client=any(p.apps) and client=any(e.apps)
$$;
revoke all on function enexia_private.authority(uuid,uuid,text) from public,anon,authenticated,service_role;

-- Public lookup consumes a hint exactly once. No membership or session
-- information is returned. Destination login and native authorization remain mandatory.
create function public.enexia_landing(p_hint uuid, p_app text) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  item enexia_private.launches%rowtype;
  result uuid;
begin
  delete from enexia_private.launches where hint=p_hint and target_app=p_app returning * into item;
  if not found or item.expires_at<=clock_timestamp() then return null; end if;
  select p.canonical_id into result from enexia_private.policies p
    join enexia_private.entitlements e using(org_id)
    where p.org_id=item.org_id and p.revision=item.revision and e.user_id=item.user_id
      and not p.pause_connections and e.connected and enexia_private.authority(p.org_id,e.user_id,item.source_app) is not null
      and enexia_private.authority(p.org_id,e.user_id,p_app) is not null;
  return result;
end;
$$;
revoke all on function public.enexia_landing(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.enexia_landing(uuid,text) to anon;

-- Install as the staging PostgREST db-pre-request hook. Ordinary non-SAML
-- sessions retain their existing permissions. The control RPC validates its
-- own client and must remain reachable from Atlas when Memoire is disabled.
create function public.enexia_pre_request() returns void
language plpgsql stable security definer set search_path='' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  tenant uuid;
  providers text[];
begin
  if claims->>'role' is distinct from 'authenticated'
     or current_setting('request.path',true)='/rpc/enexia_control' then return; end if;
  select array_agg(x->>'provider') into providers
    from jsonb_array_elements(claims->'amr') x where x->>'method'='sso/saml';
  if providers is null then return; end if;
  select p.org_id into tenant from enexia_private.policies p join enexia_private.organizations o using(org_id)
    where o.provider_id::text=any(providers);
  if tenant is not null and (cardinality(providers)<>1 or
      enexia_private.authority(tenant,auth.uid(),'memoire') is null) then
    raise exception 'Application unavailable' using errcode='42501';
  end if;
end;
$$;
revoke all on function public.enexia_pre_request() from public;
grant execute on function public.enexia_pre_request() to anon,authenticated,service_role;

create function public.enexia_control(p_organization uuid,p_provider uuid,p_app text,p_user uuid,p_command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  headers jsonb := nullif(current_setting('request.headers',true),'')::jsonb;
  claims jsonb := nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  proof text := headers->>'x-enexia-ticket';
  op text := p_command->>'action';
  tenant uuid;
  pol enexia_private.policies%rowtype;
  rights jsonb;
  actor_role text;
  subject_id uuid;
  dept uuid;
  subject_role text;
  next_role text;
  label_value text;
  choice text;
  choices text[];
  prior jsonb;
  revised jsonb;
  object_id text;
  expected int;
  launch_hint uuid;
  roster jsonb;
  divisions jsonb;
  history jsonb;
  scope_now text;
begin
  select p.org_id into tenant from enexia_private.policies p
    join enexia_private.organizations o using(org_id)
    join enexia_private.policy_clients k using(org_id)
    where p.canonical_id=p_organization and o.provider_id=p_provider and k.app=p_app
      and k.digest=sha256(convert_to(headers->>'x-enexia-control','UTF8'));
  if tenant is null or p_user is null or op is null or jsonb_typeof(p_command)<>'object'
     or octet_length(p_command::text)>2048 then
    raise exception 'Access unavailable' using errcode='42501';
  end if;
  if p_app not in ('memoire','atlas') then raise exception 'Unregistered authority' using errcode='42501'; end if;
  if p_app='memoire' or op='bind' then
    if auth.uid() is distinct from p_user or claims->>'role' is distinct from 'authenticated'
       or claims->>'is_anonymous'='true' or jsonb_typeof(claims->'amr') is distinct from 'array'
       or (select count(*) from jsonb_array_elements(claims->'amr') a where a->>'method'='sso/saml')<>1
       or not exists(select 1 from jsonb_array_elements(claims->'amr') a
          where a->>'method'='sso/saml' and a->>'provider'=p_provider::text) then
      raise exception 'Identity unavailable' using errcode='42501';
    end if;
  elsif p_app='atlas' and op<>'inspect' then
    if not exists(select 1 from enexia_private.policy_sessions s where s.org_id=tenant
        and s.user_id=p_user and s.ticket=sha256(convert_to(proof,'UTF8')) and s.expires_at>now()) then
      raise exception 'Session unavailable' using errcode='42501';
    end if;
  end if;
  -- Serialize mutations per tenant, then re-read the actor under the lock.
  if op in ('access','inspect','bind','snapshot','workspace','launch','entities','insights','reserve','agent','analytics','notifications','catalog','evidence') then
    select * into pol from enexia_private.policies where org_id=tenant for share;
  else
    select * into pol from enexia_private.policies where org_id=tenant for update;
  end if;
  rights := enexia_private.authority(tenant,p_user,p_app);
  if rights is null then raise exception 'Access unavailable' using errcode='42501'; end if;
  if op='bind' then
    if p_app<>'atlas' or proof is null or proof !~ '^[A-Za-z0-9_-]{43}$'
       or claims->>'exp' is null or (claims->>'exp')::bigint<=extract(epoch from now()) then
      raise exception 'Session unavailable' using errcode='42501';
    end if;
    delete from enexia_private.policy_sessions where org_id=tenant and expires_at<=now();
    insert into enexia_private.policy_sessions values
      (tenant,p_user,sha256(convert_to(proof,'UTF8')),least(now()+interval '8 hours',to_timestamp((claims->>'exp')::bigint)));
    return rights;
  end if;
  if op in ('analytics','goals','checkin','notifications','configure') then
    if (rights->'features' @> '["references","links","automation","analytics"]'::jsonb) is not true
       or (p_command->>'revision')::int is distinct from pol.revision
       or (p_command->>'scope'='team' and (
         rights->>'role' not in ('owner','admin','auditor') or not (rights->'features' ? 'teamAnalytics')
       )) then raise exception 'Analytics unavailable' using errcode='42501'; end if;
    if op in ('notifications','configure') then
      if (rights->'features' ? 'activity') is not true then raise exception 'Activity disabled'; end if;
      return enexia_private.notification_settings(tenant,p_provider,p_user,p_command);
    end if;
    if op <> 'analytics' then
      if op='checkin' and (rights->>'role'='auditor' or
        (p_command->>'scope'='team' and rights->>'role' not in ('owner','admin'))) then
        raise exception 'Read only' using errcode='42501';
      end if;
      return enexia_private.goals(tenant,p_provider,p_user,p_command);
    end if;
    return enexia_private.analytics_report(tenant,p_provider,p_user,p_command);
  end if;
  if op='agent' then
    if (rights->'features' @> '["references","links","insights","copilot","automation","agents"]'::jsonb) is not true
       or rights->>'role' not in ('owner','admin','member')
       or (p_command->>'revision')::int is distinct from pol.revision then
      raise exception 'Agent unavailable' using errcode='42501';
    end if;
    return enexia_private.review_agent(tenant,p_provider,p_user,p_app,pol.revision,p_command);
  end if;
  if op='reserve' then
    if (rights->'features' @> '["references","links","insights","copilot","generation"]'::jsonb) is not true
       or (p_command->>'revision')::int is distinct from pol.revision then
      raise exception 'Copilot unavailable' using errcode='42501';
    end if;
    insert into enexia_private.copilot_usage as used
      values (tenant,p_user,(now() at time zone 'UTC')::date,date_trunc('minute',now()),1,1)
      on conflict (org_id,user_id) do update set
        utc_day=excluded.utc_day, minute_start=excluded.minute_start,
        daily=case when used.utc_day=excluded.utc_day then used.daily+1 else 1 end,
        burst=case when used.minute_start=excluded.minute_start then used.burst+1 else 1 end
      where (used.utc_day<excluded.utc_day or (used.utc_day=excluded.utc_day and used.daily<30))
        and (used.minute_start<excluded.minute_start
          or (used.minute_start=excluded.minute_start and used.burst<6));
    if not found then raise exception 'Copilot unavailable' using errcode='42501'; end if;
    return jsonb_build_object('reserved',true);
  end if;
  if op='insights' then
    if (rights->'features' @> '["references","links","insights"]'::jsonb) is not true then
      raise exception 'Review unavailable' using errcode='42501';
    end if;
    return enexia_private.insight_graph(tenant,p_provider,p_user,p_app,p_command->'request');
  end if;
  if op='entities' then
    if not (rights->'features' @> '["links","references"]'::jsonb) then
      raise exception 'Linking unavailable' using errcode='42501';
    end if;
    return enexia_private.entity_command(tenant,p_provider,p_user,p_app,p_command->'request');
  end if;
  if op='inspect' then return jsonb_build_object('features',rights->'features'); end if;
  if op='access' then return rights; end if;
  if op in ('workspace','launch') then
    select array_agg(k.app order by k.app) into choices
      from enexia_private.policy_clients k
      join enexia_private.entitlements e using(org_id)
      where k.org_id=tenant and e.user_id=p_user and k.app=any(pol.apps)
        and k.app=any(e.apps) and (k.app=p_app or (e.connected and not pol.pause_connections));
    if op='workspace' then return rights || jsonb_build_object('apps',choices); end if;
    choice := p_command->>'target';
    if choice is null or choice=p_app or not (choice=any(choices))
       or (p_command->>'revision')::int is distinct from pol.revision then
      raise exception 'Launch unavailable' using errcode='42501';
    end if;
    insert into enexia_private.launches(org_id,user_id,source_app,target_app,revision,expires_at)
      values(tenant,p_user,p_app,choice,pol.revision,clock_timestamp()+interval '90 seconds')
      on conflict(org_id,user_id,target_app) do update set source_app=excluded.source_app,
        revision=excluded.revision,hint=excluded.hint,expires_at=excluded.expires_at
      returning hint into launch_hint;
    return jsonb_build_object('hint',launch_hint);
  end if;
  actor_role := rights->>'role';
  if actor_role not in ('owner','admin','auditor') then
    raise exception 'Administration unavailable' using errcode='42501';
  end if;
  if op in ('guard','attest','evidence') then
    if (op<>'evidence' and actor_role<>'owner')
       or p_command->>'expected' is distinct from pol.canonical_id::text then
      raise exception 'Governance unavailable' using errcode='42501';
    end if;
    if (p_command->>'revision')::int is distinct from pol.revision then
      raise exception 'Refresh required' using errcode='PT409';
    end if;
  end if;
  if op in ('catalog','installation') then
    if actor_role<>'owner' or (p_command->>'expected')::uuid is distinct from pol.canonical_id then
      raise exception 'Marketplace unavailable' using errcode='42501';
    end if;
    if (p_command->>'revision')::int is distinct from pol.revision then
      raise exception 'Refresh required' using errcode='PT409';
    end if;
    if op='installation' then
      if not exists(select 1 from enexia_private.policy_clients k where k.org_id=tenant
        and k.app=p_command->>'key' and k.app<>p_app) or
        ((p_command->>'key')=any(pol.apps)) is not distinct from (p_command->>'enabled')::boolean then
        raise exception 'Invalid app transition' using errcode='42501';
      end if;
      op := 'toggle';
    end if;
  end if;
  if op not in ('snapshot','catalog','evidence') then
    if actor_role='auditor' then raise exception 'Read only' using errcode='42501'; end if;
    expected := (p_command->>'revision')::int;
    if expected is distinct from pol.revision then raise exception 'Refresh required' using errcode='PT409'; end if;
    label_value := btrim(p_command->>'name');
    if op in ('rename','department') and (label_value is null or length(label_value) not between 1 and 80
      or label_value ~ '[[:cntrl:]]') then raise exception 'Invalid name' using errcode='22023'; end if;
    if op='guard' and actor_role='owner' then
      object_id := p_command->>'key';
      revised := p_command->'enabled';
      if jsonb_typeof(revised) is distinct from 'boolean' or object_id is null
         or object_id not in ('pauseConnections','restrictAI') then
        raise exception 'Unknown control' using errcode='42501';
      end if;
      prior := to_jsonb(case when object_id='pauseConnections' then pol.pause_connections else pol.restrict_ai end);
      if prior=revised then raise exception 'Already applied' using errcode='PT409'; end if;
      if object_id='pauseConnections' then
        update enexia_private.policies set pause_connections=(revised='true'::jsonb) where org_id=tenant;
        delete from enexia_private.launches where org_id=tenant;
      else
        update enexia_private.policies set restrict_ai=(revised='true'::jsonb) where org_id=tenant;
      end if;
    elsif op='attest' and actor_role='owner' then
      scope_now := enexia_private.review_scope(tenant);
      if p_command->'confirmed' is distinct from 'true'::jsonb or scope_now is null
         or p_command->>'scope' is distinct from scope_now then
        raise exception 'Refresh required' using errcode='PT409';
      end if;
      object_id := 'accessReview';
      prior := to_jsonb(pol.reviewed_revision);
      revised := to_jsonb(pol.revision+1);
      update enexia_private.policies set reviewed_at=clock_timestamp(), reviewed_revision=revision+1,
        reviewed_scope=scope_now where org_id=tenant;
    elsif op='rename' and actor_role='owner' then
      object_id := 'organization';
      prior := to_jsonb(pol.label);
      revised := to_jsonb(label_value);
      update enexia_private.policies set label=label_value where org_id=tenant;
    elsif op='department' then
      insert into enexia_private.departments(org_id,label) values(tenant,label_value) returning id into dept;
      object_id := dept::text;
      revised := to_jsonb(label_value);
    elsif op='removeDepartment' then
      dept := (p_command->>'id')::uuid;
      delete from enexia_private.departments where org_id=tenant and id=dept returning to_jsonb(label) into prior;
      if not found then raise exception 'Department unavailable' using errcode='42501'; end if;
      object_id := dept::text;
    elsif op='toggle' and actor_role='owner' then
      choice := p_command->>'key';
      if choice in ('memoire','atlas') and choice<>p_app then
        choices := pol.apps;
      elsif choice in ('references','automation','activity','discovery','links','insights','copilot','generation','agents','analytics','teamAnalytics') then
        choices := pol.features;
      else raise exception 'Setting unavailable' using errcode='42501'; end if;
      object_id := choice;
      prior := to_jsonb(choice=any(choices));
      if jsonb_typeof(p_command->'enabled') is distinct from 'boolean' then raise exception 'Invalid setting'; end if;
      revised := p_command->'enabled';
      choices := array_remove(choices,choice);
      if revised='true'::jsonb then choices := array_append(choices,choice); end if;
      if choice in ('memoire','atlas') then
        update enexia_private.policies set apps=choices where org_id=tenant;
      else
        update enexia_private.policies set features=choices where org_id=tenant;
      end if;
    elsif op='member' then
      subject_id := (p_command->>'id')::uuid;
      dept := (p_command->>'department')::uuid;
      next_role := p_command->>'role';
      select coalesce(e.role,'member'), jsonb_build_object('role',coalesce(e.role,'member'),
        'active',coalesce(e.active,false),'department',e.department,
        'apps',coalesce(e.apps,'{}'::text[]),'connected',coalesce(e.connected,false))
        into subject_role,prior
        from public.organization_memberships m left join enexia_private.entitlements e using(org_id,user_id)
        where m.org_id=tenant and m.user_id=subject_id and btrim(m.role::text)<>'' for share of m;
      if not found or subject_id=p_user or subject_role='owner' or next_role is null
         or next_role not in ('member','auditor','admin')
         or (actor_role='admin' and (subject_role<>'member' or next_role<>'member'))
         or (dept is not null and not exists(select 1 from enexia_private.departments where org_id=tenant and id=dept))
         or jsonb_typeof(p_command->'apps') is distinct from 'array'
         or jsonb_typeof(p_command->'active') is distinct from 'boolean'
         or jsonb_typeof(p_command->'connected') is distinct from 'boolean' then
        raise exception 'Member unavailable' using errcode='42501';
      end if;
      select coalesce(array_agg(distinct app order by app),'{}') into choices
        from jsonb_array_elements_text(p_command->'apps') as a(app);
      if not choices <@ array['memoire','atlas'] or cardinality(choices)<>jsonb_array_length(p_command->'apps') then
        raise exception 'Invalid application' using errcode='22023';
      end if;
      insert into enexia_private.entitlements(org_id,user_id,role,department,active,apps,connected)
        values(tenant,subject_id,next_role,dept,(p_command->>'active')::boolean,choices,(p_command->>'connected')::boolean)
        on conflict(org_id,user_id) do update set role=excluded.role,department=excluded.department,
          active=excluded.active,apps=excluded.apps,connected=excluded.connected;
      revised := jsonb_build_object('role',next_role,'department',dept,'active',p_command->'active',
        'apps',choices,'connected',p_command->'connected');
      if not (p_command->>'active')::boolean or not ('atlas'=any(choices)) then
        delete from enexia_private.policy_sessions where org_id=tenant and user_id=subject_id;
      end if;
      object_id := subject_id::text;
    else
      raise exception 'Operation unavailable' using errcode='42501';
    end if;
    update enexia_private.policies set revision=revision+1 where org_id=tenant returning * into pol;
    insert into enexia_private.policy_log(org_id,revision,actor,app,operation,target,previous,updated)
      values(tenant,pol.revision,p_user,p_app,op,object_id,prior,revised);
  end if;
  if p_command->>'action' in ('catalog','installation') then
    return jsonb_build_object('revision',pol.revision,'installed',pol.apps,'registered',
      (select array_agg(k.app order by k.app) from enexia_private.policy_clients k where k.org_id=tenant));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(u.email,m.user_id::text),
      'role',coalesce(e.role,'member'),'department',e.department,'active',coalesce(e.active,false),
      'apps',coalesce(e.apps,'{}'::text[]),'connected',coalesce(e.connected,false))
      order by u.email,m.user_id),'[]') into roster
    from public.organization_memberships m join auth.users u on u.id=m.user_id
    left join enexia_private.entitlements e on e.org_id=m.org_id and e.user_id=m.user_id
    where m.org_id=tenant and btrim(m.role::text)<>'';
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.label) order by d.label),'[]') into divisions
    from enexia_private.departments d where d.org_id=tenant;
  select coalesce(jsonb_agg(to_jsonb(v) order by v.revision desc),'[]') into history from (
    select revision,changed_at,actor,app,operation,target,previous,updated from enexia_private.policy_log
      where org_id=tenant order by revision desc limit 50
  ) v;
  scope_now := enexia_private.review_scope(tenant);
  return jsonb_build_object('organization',pol.label,'revision',pol.revision,'role',actor_role,'actor',p_user,
    'governance',jsonb_build_object('organizationId',pol.canonical_id,'scope',scope_now,
      'pauseConnections',pol.pause_connections,'restrictAI',pol.restrict_ai,
      'reviewedAt',pol.reviewed_at,'reviewedRevision',pol.reviewed_revision,
      'current',coalesce(pol.reviewed_revision=pol.revision and pol.reviewed_scope=scope_now
        and pol.reviewed_at>clock_timestamp()-interval '90 days',false)),
    'apps',pol.apps,'features',pol.features,'members',roster,'departments',divisions,'audit',history);
end;
$$;
revoke all on function public.enexia_control(uuid,uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.enexia_control(uuid,uuid,text,uuid,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
commit;
