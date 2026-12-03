-- 0031: a small index for the background worker's question "which Rummy rooms are playing right now?". NOT APPLIED by Claude: review, then run once in the SQL editor.
-- Checked: rooms had no index on status (only a partial one for status = 'waiting' and a partial unique one on code), so the worker's query
-- (status = 'playing', every 2 seconds) would have scanned the whole table as it grows. This partial index holds only the playing rooms and also carries
-- the version column, so the query is answered from the index alone.
-- Rollback: DROP INDEX public.rooms_playing_idx;
CREATE INDEX IF NOT EXISTS rooms_playing_idx ON public.rooms (id) INCLUDE (version) WHERE status = 'playing';
