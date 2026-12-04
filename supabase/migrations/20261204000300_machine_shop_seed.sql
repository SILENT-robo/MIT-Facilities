-- Seed the MIT Workshop machine shop and its machines.
-- Machine types come from the MIT Workshop lab page on manipal.edu.
-- Quantities are not published, so one of each is added; the in-charge
-- can add more units from the in-charge page.

insert into public.facilities (slug, name, description, location_text, opening_hours)
values (
  'machine-shop',
  'MIT Workshop machine shop',
  'Conventional, CNC and non-traditional machining, prototyping and welding for student projects.',
  'MIT Workshops, opposite the Chemical Engineering Department, MIT Manipal',
  'Monday to Saturday, 9:00 to 17:00'
)
on conflict (slug) do nothing;

insert into public.machines (facility_id, code, name, category, description, needs_operator, sort_order)
select f.id, m.code, m.name, m.category, m.description, m.needs_operator, m.sort_order
from public.facilities f
cross join (values
  ('CNC-TC-01',  'CNC turning centre',          'CNC machining',             'Turned parts to drawing: shafts, bushes, threads and profiles.', true, 10),
  ('CNC-VMC-01', 'CNC vertical machining centre','CNC machining',            'Facing, slotting, drilling and contouring of prismatic parts.', true, 20),
  ('CNC-TM-01',  'CNC turn-mill centre',        'CNC machining',             'Turning and milling in one setup for complex round parts.', true, 30),
  ('LTH-01',     'Centre lathe',                'Conventional machining',    'Manual turning, facing, taper turning and thread cutting.', true, 40),
  ('MIL-01',     'Milling machine',             'Conventional machining',    'Manual face, slot and keyway milling.', true, 50),
  ('GRD-01',     'Grinding machine',            'Conventional machining',    'Surface finishing to close tolerances.', true, 60),
  ('SHP-01',     'Shaping machine',             'Conventional machining',    'Flat surfaces, slots and keyways by reciprocating stroke.', true, 70),
  ('DRL-01',     'Drilling machine',            'Conventional machining',    'Drilling, reaming and tapping.', true, 80),
  ('WEDM-01',    'Wire EDM',                    'Non-traditional machining', 'Wire cutting of hardened and conductive material to a profile.', true, 90),
  ('EDMD-01',    'EDM drilling',                'Non-traditional machining', 'Small, deep holes in conductive material.', true, 100),
  ('EDM-01',     'Spark erosion machine',       'Non-traditional machining', 'Die-sinking EDM for cavities and fine features.', true, 110),
  ('AWJ-01',     'Abrasive water jet',          'Non-traditional machining', 'Cold cutting of metal, glass, stone and composites.', true, 120),
  ('3DP-01',     'Polymer 3D printer',          'Prototyping',               'Plastic prototypes printed from STL or 3MF files.', true, 130),
  ('LSR-01',     'Laser cutting machine',       'Prototyping',               'Cutting and engraving sheet material from DXF or SVG.', true, 140),
  ('PIM-01',     'Plastic injection moulding',  'Prototyping',               'Small batches of moulded plastic parts.', true, 150),
  ('WLD-ARC-01', 'Electric arc welding',        'Welding',                   'Manual metal arc welding of steel fabrications.', true, 160),
  ('WLD-TM-01',  'TIG and MIG welding',         'Welding',                   'Clean welds on steel, stainless and aluminium.', true, 170),
  ('WLD-OXY-01', 'Oxy-acetylene welding',       'Welding',                   'Gas welding, brazing and cutting.', true, 180),
  ('DCM-01',     'Diamond cutting machine',     'Cutting',                   'Precision sectioning of hard samples.', true, 190)
) as m(code, name, category, description, needs_operator, sort_order)
where f.slug = 'machine-shop'
on conflict (code) do nothing;
