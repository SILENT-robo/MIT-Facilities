-- New first stage: the student's faculty guide approves before the in-charge sees it.
alter type public.request_status add value if not exists 'faculty_review' before 'pending_approval';
