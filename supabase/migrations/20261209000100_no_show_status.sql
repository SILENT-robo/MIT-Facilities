-- A booked slot the student did not turn up for. Enum values must be
-- committed before they are used, so this lives in its own migration.
alter type public.request_status add value if not exists 'no_show' after 'completed';
