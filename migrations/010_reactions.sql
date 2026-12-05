alter table players add column if not exists react_at bigint not null default 0;

create table if not exists reactions (
  id bigserial primary key,
  emoji text not null,
  created_at bigint not null
);
