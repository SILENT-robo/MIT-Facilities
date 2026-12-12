-- Replace the MIT Workshop machines with the equipment of the four labs
-- that came from the former Department of Mechatronics (now part of the
-- School of Mechanical Engineering, MIT Manipal).
--
-- Source: "Specialised Laboratories" on
-- https://www.manipal.edu/academics/departments/school-of-mechanical-engineering
-- (scraped 2026-12-12, raw text in research/mechatronics-labs-raw.json).
-- Which labs were Mechatronics is inferred: these four were the labs listed
-- under the old Mechatronics pages; the new page doesn't say.
-- Quantities are not published, so one of each is added. The lab name is
-- stored as the machine category, so the board and request form group by lab.
--
-- Old workshop machines are hidden (active = false), not deleted, because
-- past requests point at them. Undo: set active = true on those codes and
-- false on the codes below.

update public.machines set active = false
where code in (
  'CNC-TC-01', 'CNC-VMC-01', 'CNC-TM-01', 'LTH-01', 'MIL-01', 'GRD-01', 'SHP-01',
  'DRL-01', 'WEDM-01', 'EDMD-01', 'EDM-01', 'AWJ-01', '3DP-01', 'LSR-01', 'PIM-01',
  'WLD-ARC-01', 'WLD-TM-01', 'WLD-OXY-01', 'DCM-01'
);

insert into public.machines (facility_id, code, name, category, description, needs_operator, sort_order, active)
select f.id, m.code, m.name, m.category, m.description, m.needs_operator, m.sort_order, true
from public.facilities f
cross join (values
  -- Robotics Lab
  ('ROB-ABB-01', 'ABB IRB 2600 industrial robot',   'Robotics Lab', 'Six-axis industrial manipulator for trajectory tracking, pick-and-place and stacking.', true, 10),
  ('ROB-UR5-01', 'Universal Robots UR5 cobot',      'Robotics Lab', 'Six-axis collaborative arm for pick-and-place and programming practice.', true, 20),
  ('ROB-TB2-01', 'TurtleBot 2 mobile robot',        'Robotics Lab', 'ROS mobile base for path planning, obstacle avoidance and localisation.', true, 30),
  ('ROB-TB4-01', 'TurtleBot 4 mobile robot',        'Robotics Lab', 'ROS 2 mobile robot for mapping and autonomous navigation.', true, 40),
  -- Industrial Internet of Things (IIoT) Laboratory
  ('IOT-CDAC-01', 'CDAC IoT motes and gateway kit', 'IIoT Lab', 'Sensor motes, gateways and sensing modules for industrial IoT networks.', true, 110),
  ('IOT-TIVA-01', 'TI TIVA C series boards',        'IIoT Lab', 'ARM Cortex-M boards for embedded systems, UART and timer work.', true, 120),
  ('IOT-STM-01',  'STM microcontroller boards',   'IIoT Lab', 'Microcontroller boards for embedded and IoT projects.', true, 130),
  ('IOT-RF-01',   'TI CC110L and CC3100 wireless modules', 'IIoT Lab', 'Sub-GHz RF and Wi-Fi modules for wireless communication experiments.', true, 140),
  ('IOT-NET-01',  'Industrial networking workstation', 'IIoT Lab', 'Workstation with Cisco Packet Tracer for industrial network design.', true, 150),
  -- Integrated Electronics Lab (Sensorics and PLC)
  ('IEL-SEN-01', 'Bosch Rexroth sensorics trainer', 'Sensorics and PLC Lab', 'Inductive, capacitive, optical, ultrasonic and magnetic sensors with controller integration.', true, 210),
  ('IEL-PLC-01', 'PLC automation trainer',          'Sensorics and PLC Lab', 'PLC station for configuration, calibration, data acquisition and control.', true, 220),
  -- Hydraulics and Pneumatics Lab
  ('HPL-HYD-01', 'Bosch Rexroth hydraulics workstation', 'Hydraulics and Pneumatics Lab', 'Modular hydraulic pumps, valves and actuators with closed-loop control.', true, 310),
  ('HPL-PNE-01', 'Festo pneumatics workstation',    'Hydraulics and Pneumatics Lab', 'Pneumatic actuators, valves, solenoids and relays for fluid-power circuits.', true, 320),
  ('HPL-EPN-01', 'Electro-pneumatic PLC control kit', 'Hydraulics and Pneumatics Lab', 'Sensors, solenoids and PLC for automated pneumatic sequences.', true, 330)
) as m(code, name, category, description, needs_operator, sort_order)
where f.slug = 'machine-shop'
on conflict (code) do update set
  name = excluded.name, category = excluded.category, description = excluded.description,
  sort_order = excluded.sort_order, active = true;
