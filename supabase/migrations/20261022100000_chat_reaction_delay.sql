-- How long the room holds an AI chat message back after its video offset.
-- NULL = the original 10s: older AI chat is stamped at the START of the line it
-- reacts to, so it needs the full read-and-type delay. Reply-per-sentence chat
-- is stamped at the END of its sentence and saves 2 here. Without a per-row
-- value, shortening the delay for the new chat made all older chat run early.
alter table public.chat_messages
  add column if not exists reaction_delay_seconds smallint
  check (reaction_delay_seconds is null or reaction_delay_seconds between 0 and 60);
