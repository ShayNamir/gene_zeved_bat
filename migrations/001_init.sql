create table if not exists game (
  id int primary key,
  epoch text not null,
  phase text not null default 'lobby',
  q_index int not null default -1,
  q_total int not null default 0,
  current jsonb,
  starts_at bigint not null default 0,
  deadline bigint not null default 0,
  results jsonb,
  version int not null default 0,
  seeded boolean not null default false,
  pin_hash text,
  pin_salt text
);

create table if not exists questions (
  id text primary key,
  position int not null,
  type text not null,
  text text not null,
  answers jsonb not null,
  correct jsonb not null default '[]',
  time_limit int not null default 20,
  image text,
  image_v int not null default 0
);

create table if not exists players (
  id text primary key,
  name text not null,
  name_key text not null,
  token text not null,
  score int not null default 0,
  streak int not null default 0,
  last_points int not null default 0,
  prev_rank int not null default 0,
  joined_at bigint not null
);

create unique index if not exists players_name_key_idx on players (name_key);

create table if not exists answers (
  player_id text not null,
  q_index int not null,
  choice int not null,
  elapsed_ms int not null,
  correct boolean,
  points int not null default 0,
  primary key (player_id, q_index)
);

create index if not exists answers_q_index_idx on answers (q_index);

create table if not exists auth_fails (
  ip text primary key,
  fails int not null default 0,
  lock_until bigint not null default 0
);
