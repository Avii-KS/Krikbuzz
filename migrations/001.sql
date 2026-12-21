create table if not exists summaries(innings_id int primary key,highlights jsonb not null check(jsonb_array_length(highlights)=3),generated boolean default false);
create index if not exists innings_history on balls (((data->>'innings')::int),seq);
create index if not exists open_picks on predictions(over_id) where points is null;
create index if not exists ready_jobs on jobs(seq) where attempts<3;
create table if not exists simulator_status(id int primary key, heartbeat bigint);
