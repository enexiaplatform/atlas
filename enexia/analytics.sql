-- Install after entities.sql on the isolated issuer. Enrollment and the
-- owner switch are independent. There is no default enrollment or backfill.
begin;
create table enexia_private.analytics_spaces (
  org_id uuid not null, provider_id uuid not null, workspace_id uuid not null,
  workflow_id text not null default 'enexia.entities.v1' check(workflow_id='enexia.entities.v1'),
  enrolled_at timestamptz not null default clock_timestamp(),
  primary key(org_id,provider_id,workspace_id),
  foreign key(org_id,provider_id,workflow_id,workspace_id) references enexia_private.routes on delete cascade
);
create table enexia_private.metric_days (
  org_id uuid not null, provider_id uuid not null, workspace_id uuid not null, user_id uuid not null,
  utc_day date not null, links integer not null default 0, watches integer not null default 0,
  approvals integer not null default 0, cancellations integer not null default 0,
  primary key(org_id,provider_id,workspace_id,utc_day,user_id),
  foreign key(org_id,provider_id,workspace_id) references enexia_private.analytics_spaces on delete cascade,
  foreign key(org_id,user_id) references enexia_private.entity_owners(org_id,user_id) on delete cascade
);
alter table enexia_private.analytics_spaces enable row level security;
alter table enexia_private.metric_days enable row level security;
revoke all on enexia_private.analytics_spaces,enexia_private.metric_days from public,anon,authenticated,service_role;

-- Count committed events once, even when the original object is later
-- removed, or execution returns the same receipt to another host.
create function enexia_private.count_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  today date := (clock_timestamp() at time zone 'UTC')::date;
  metric text := tg_table_name;
begin
  if not exists(
    select 1 from enexia_private.analytics_spaces s
    join enexia_private.entity_owners b on b.org_id=s.org_id and b.user_id=new.user_id
    where s.org_id=new.org_id and s.provider_id=new.provider_id and s.workspace_id=new.workspace_id
      and enexia_private.authority(s.org_id,b.user_id,'memoire')->'features'
        @> '["references","links","automation","analytics"]'::jsonb
  ) then return new; end if;
  if metric='agent_runs' then metric := new.state; end if;
  insert into enexia_private.metric_days as d(org_id,provider_id,workspace_id,user_id,utc_day,
      links,watches,approvals,cancellations)
    values(new.org_id,new.provider_id,new.workspace_id,new.user_id,today,
      (metric='entity_links')::int,(metric='watches')::int,(metric='completed')::int,(metric='cancelled')::int)
    on conflict(org_id,provider_id,workspace_id,utc_day,user_id) do update set
      links=d.links+excluded.links,watches=d.watches+excluded.watches,
      approvals=d.approvals+excluded.approvals,cancellations=d.cancellations+excluded.cancellations;
  return new;
end;
$$;
revoke all on function enexia_private.count_activity() from public,anon,authenticated,service_role;
create trigger analytics_link after insert on enexia_private.entity_links
  for each row execute function enexia_private.count_activity();
create trigger analytics_watch after insert on enexia_private.watches
  for each row when (new.workflow_id='atlas.reference.review.v1') execute function enexia_private.count_activity();
create trigger analytics_resolution after update of state on enexia_private.agent_runs
  for each row when (old.state='pending' and new.state in ('completed','cancelled'))
  execute function enexia_private.count_activity();

-- Called by enexia_control under the same policy lock and subject proof.
create function enexia_private.analytics_report(tenant uuid, provider uuid, person uuid, cmd jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  space_id uuid := (cmd->>'workspaceId')::uuid;
  audience text := cmd->>'scope';
  span int := (cmd->>'days')::int;
  today date := (clock_timestamp() at time zone 'UTC')::date;
  since_day date;
  result jsonb;
begin
  if audience is null or audience not in ('personal','team') or span is null or span not in (7,30,90)
     or cmd->>'asOf' is distinct from today::text then
    raise exception 'Analytics unavailable' using errcode='42501';
  end if;
  select (s.enrolled_at at time zone 'UTC')::date into since_day
    from enexia_private.analytics_spaces s
    join enexia_private.entity_owners b on b.org_id=s.org_id and b.user_id=person
    join enexia_private.routes w on w.org_id=s.org_id and w.provider_id=s.provider_id
      and w.workspace_id=s.workspace_id and w.workflow_id='atlas.reference.review.v1'
    where s.org_id=tenant and s.provider_id=provider and s.workspace_id=space_id for share of s,b,w;
  if not found then raise exception 'Analytics unavailable' using errcode='42501'; end if;
  -- Hide gaps after a pause. Do not compare partial enablement days.
  select greatest(since_day,(max(changed_at) at time zone 'UTC')::date) into since_day
    from enexia_private.policy_log where org_id=tenant and operation='toggle'
      and target in ('memoire','atlas','analytics','references','automation','links') and previous<>updated;
  with people as (
    select b.user_id from enexia_private.entity_owners b
      join enexia_private.entitlements e using(org_id,user_id)
      join public.organization_memberships m using(org_id,user_id)
      where b.org_id=tenant and (audience='team' or b.user_id=person)
        and e.active and e.connected and e.apps @> array['memoire','atlas'] and btrim(m.role::text)<>''
  ), edges as (
    select l.user_id,l.record_kind,l.record_ref,l.relation
      from enexia_private.entity_links l join people p using(user_id)
      where l.org_id=tenant and l.provider_id=provider and l.workspace_id=space_id
  ), records as (
    select user_id,record_kind,record_ref from edges group by user_id,record_kind,record_ref
  ), totals as (
    select d.utc_day,sum(d.links) as links,sum(d.watches) as watches,
      sum(d.approvals) as approvals,sum(d.cancellations) as cancellations
      from enexia_private.metric_days d join people p using(user_id)
      where d.org_id=tenant and d.provider_id=provider and d.workspace_id=space_id
        and d.utc_day between greatest(since_day,today-2*span) and today group by d.utc_day
  )
  select jsonb_build_object('asOf',today,'since',since_day,'scope',audience,'days',span,
    'links',(select count(*) from edges),
    'challenged',(select count(*) from edges where relation='contradicts'),
    'watches',(select count(*) from enexia_private.watches w join people p using(user_id)
      where w.org_id=tenant and w.provider_id=provider and w.workspace_id=space_id
        and w.workflow_id='atlas.reference.review.v1'),
    'kinds',(select jsonb_build_object('account',count(*) filter(where record_kind='account'),
      'contact',count(*) filter(where record_kind='contact'),'stakeholder',count(*) filter(where record_kind='stakeholder'),
      'opportunity',count(*) filter(where record_kind='opportunity'),'knowledge',count(*) filter(where record_kind='knowledge'))
      from records),
    'activity',coalesce((select jsonb_agg(jsonb_build_array(utc_day,links,watches,approvals,cancellations)
      order by utc_day) from totals),'[]'::jsonb)) into result;
  return result;
end;
$$;
revoke all on function enexia_private.analytics_report(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
