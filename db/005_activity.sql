set local search_path=atlas,pg_catalog;

-- A receipt is personal, append-only and specific to one notification transition.
-- Keep no document content or session identifiers.
create table enexia_reads (
  workspace_id uuid not null,
  principal_id uuid not null references principals,
  asset_id uuid not null,
  version int not null,
  kind text not null check (kind in ('due','expired','changed')),
  source text not null check (source in ('atlas','memoire')),
  read_at timestamptz not null default clock_timestamp(),
  primary key(workspace_id,principal_id,asset_id,version,kind),
  foreign key(workspace_id,asset_id,version) references knowledge_asset_versions
);
alter table enexia_reads enable row level security;
create policy own_receipts on enexia_reads
  using (principal_id=actor() and member_role(workspace_id) in ('viewer','editor','reviewer'))
  with check (principal_id=actor() and member_role(workspace_id) in ('viewer','editor','reviewer'));
grant select,insert on enexia_reads to atlas_runtime;
