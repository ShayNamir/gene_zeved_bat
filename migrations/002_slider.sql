alter table questions add column if not exists slider jsonb;
alter table answers add column if not exists value double precision;
