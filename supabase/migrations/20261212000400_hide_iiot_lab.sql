-- Hide the IIoT Lab equipment for now. Hidden, not deleted (active = false),
-- so the board and request form skip it and the in-charge can still see it.
-- Undo: update public.machines set active = true where category = 'IIoT Lab';

update public.machines set active = false where category = 'IIoT Lab';
