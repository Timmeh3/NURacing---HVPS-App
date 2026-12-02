// NURacing HVPS app - written content (Learn, How-to, Resolver, Maths text, Glossary)
// Sources: CM200 Hardware Manual 0A-0162-05, CM200 Software Manual 0A-0163-04, Cascadia EMRAX setup guide rev 1.2,
// Cascadia Key Information v0.4 (NU Racing), EMRAX 228 technical data 4.5, Tamagawa TS2620N1095E161, NU26 EEPROM files,
// PEN_ECU_V6.6, NU24.dbc, resolver checking.xlsx. Markup: **bold**, `code`.
'use strict';

const CAR = {
  pack: '108S1P SLPB9675175 pouch cells, 14 Ah, 453.6 V max (4.2 V/cell), 6.35 kWh',
  bms: 'Batrium WatchMon (CAN 0x500-0x507)',
  inverter: 'Cascadia CM200DX, firmware 6533 (20250513), 12 kHz PWM',
  motor: 'EMRAX 228 Medium Voltage, liquid cooled, 10 pole pairs',
  resolver: 'Tamagawa TS2620N1095E161 (5X)',
  pen: 'Teensy 4.0 running PEN_ECU_V6.6',
  can: '500 kbit/s, 11-bit IDs, inverter ID offset 0xA0',
  dash: 'MoTeC C125 dash/logger',
  drive: 'Chain 46:14 (3.29:1), 16" tyres',
};

const LEARN = [
 { id: 'what', t: 'What the HVPS is', s: 'The parts that turn battery power into wheel torque', b: [
  {p: 'The **High Voltage Powertrain System (HVPS)** is the electric motor, the motor controller (inverter), the **Pedal Electronic Node (PEN)** and all the software that runs them. It decides how hard the car accelerates, its top speed and how efficiently it uses the battery - one of the most performance-critical systems on the car.'},
  {p: 'Three other systems feed it and are worth understanding even though they belong to other people: the **Tractive Battery System** (the HV pack and its BMS), the **Low Voltage** system (12 V, shutdown circuit) and the **Data** system (CAN, MoTeC).'},
  {svg: 'system'},
  {h: 'NU26 at a glance'},
  {table: {head: ['Part', 'NU26'], rows: [
    ['Tractive battery', CAR.pack], ['BMS', CAR.bms], ['Motor controller', CAR.inverter], ['Motor', CAR.motor],
    ['Position sensor', CAR.resolver], ['Pedal node (PEN)', CAR.pen], ['CAN bus', CAR.can], ['Dash / logging', CAR.dash],
    ['Final drive', CAR.drive]]}},
 ]},
 { id: 'torque', t: 'From pedal to wheel torque', s: 'What happens every 10 ms', b: [
  {svg: 'torqueflow'},
  {steps: [
   {t: 'Pedal', b: 'Two throttle sensors (TPS1, TPS2) are read by the PEN and scaled to 0-100 %. If they disagree by more than 10 % for 100 ms the PEN marks the pedal **implausible** and sends zero torque (FSAE APPS rule).'},
   {t: 'Gates', b: 'The pedal only counts if the car is **ready to drive** (RTD), the pedal is plausible, and the brake/throttle trail flag is clear (no hard brake with throttle above `ZERO_TORQUE_APPS`).'},
   {t: 'Pedal map', b: 'Above `ZERO_TORQUE_APPS` (5 %) the pedal maps linearly to `MAX_MOTOR_TORQUE`. Below it the driver gets **regen** - up to `MAX_REGEN_TORQUE` at full lift.'},
   {t: 'Limits', b: 'The torque is capped by the **torque ramp** (`LOW_TORQUE` below `TORQUE_RAMP_START`, rising to `MAX_MOTOR_TORQUE` at `TORQUE_RAMP_END`), the **power limit** (`MAX_POWER` / motor speed) and the battery **discharge current limit** (DCL). Traction control can only lower it further.'},
   {t: 'CAN to the inverter', b: 'The PEN sends message **0x0C0** every 10 ms with the torque command, a torque limit, the enable bit and a rolling counter. Every 100 ms it sends **0x202** with the DCL and CCL so the inverter limits battery current too.'},
   {t: 'Inverter', b: 'The CM200 ramps towards the command (EEPROM torque rate limit 5 Nm per 3 ms), turns torque into d/q-axis currents using the resolver angle and switches the IGBTs at 12 kHz.'},
   {t: 'Motor to wheels', b: 'The EMRAX makes about 0.75 Nm per Arms of phase current; the 46:14 chain multiplies it by 3.29 at the rear wheels.'},
  ]},
 ]},
 { id: 'rtd', t: 'Ready to drive', s: 'How the car goes from HV on to torque', b: [
  {p: 'The PEN only sends torque after the RTD sequence (`rtd.ino`). It needs **RTD_STATE = 1** (from the dash node, message 0x20A) and the **TSMS shutdown signal = 1** (0x325).'},
  {table: {head: ['PEN state', 'What it sends', 'Moves on when'], rows: [
   ['INIT', 'Enable 0, torque gated to 0', 'RTD_STATE and TSMS both 1'],
   ['RTD_WAIT', 'Enable 1 (wakes the inverter), torque still 0', '3 s with both still 1 (drops back to INIT if either goes 0)'],
   ['RTD', 'Enable 1, torque allowed', 'Back to INIT the moment either signal drops'],
  ]}},
  {h: 'Inverter states (VSM_State in the RMS GUI)'},
  {table: {head: ['VSM_State', 'Meaning'], rows: [
   ['0', 'Start - power up, load EEPROM, self test (POST)'], ['1-3', 'Pre-charge sequence (start, active, complete)'],
   ['4', 'Wait - waiting for an enable'], ['5', 'Ready - starting to energise the motor'], ['6', 'Motor running'],
   ['7', 'Fault - check the Faults page'], ['14', 'Shutdown in process (key switch mode 1)'],
   ['15', 'Recycle power - needed after programming the EEPROM']]}},
  {tip: 'The CM200 ignores enable commands after power-up until it has seen a **disable** first (inverter enable lockout). The PEN starts in INIT sending enable 0, which satisfies this.'},
 ]},
 { id: 'safety', t: 'High voltage safety basics', s: 'Facts every new member must know', b: [
  {warn: 'This is background, not a procedure. Always follow the NURacing HV safety procedure and the team ESO. Never work on HV alone or on anything you have not been trained for.'},
  {list: [
   'Above **60 V DC** counts as high voltage under the FSAE rules. The NU26 pack reaches **453.6 V**.',
   'The CM200DX holds **650 uF** on its DC bus. Its internal resistors only bleed it slowly (70 kOhm, ~137 s for three time constants). Cascadia: if in doubt, **wait at least 10 minutes** after HV is removed and **measure** before touching the terminals.',
   'A spinning EMRAX is a generator. Turning the rear wheels charges the inverter DC bus even with the battery disconnected - about **68 V at 1000 motor rpm** (EMRAX 228 MV, 0.0478 Vrms per rpm). Keep this in mind when pushing the car or spinning the hubs.',
   'The resolver, CAN, RS-232 and program-enable pins on the CM200 are isolated from 12 V ground. Do not connect them to chassis or 12 V ground.',
   'Shutdown circuit, TSMS, IMD, BSPD and the TSAL are there to make the car safe - never bypass them.',
  ]},
 ]},
 { id: 'pen', t: 'The PEN code in two minutes', s: 'What each file in PEN_ECU_V6.6 does', b: [
  {table: {head: ['File', 'What it does'], rows: [
   ['PEN_ECU_V6.6.ino', 'setup() and loop(): CAN start-up, the 10 ms torque loop and the 100 ms housekeeping loop'],
   ['config.h', 'Every setting you tune: pins, pedal calibration, torque ramp, power, regen, TC, battery limits'],
   ['globals.h', 'Variables and the list of CAN messages the PEN listens to'],
   ['throttle.ino', 'Reads TPS1/TPS2, scales them, APPS plausibility state machine'],
   ['brakes.ino', 'Brake pressures front/rear and the brake signal (100 psi threshold)'],
   ['torque.ino', 'Pedal map, torque ramp, power and DCL limits, regen, builds and sends 0x0C0'],
   ['traction_control.ino', 'PI slip controller (drive) and regen traction control'],
   ['current_limits.ino', 'Discharge/charge current limits from SOC, cell temp and cell voltage; sends 0x202'],
   ['rtd.ino', 'Ready-to-drive state machine and the inverter command frame'],
   ['send_telemetry.ino', 'TPS, APPS, BSPD and shutdown signals to CAN for logging'],
   ['diagnostics.ino', 'Teensy temperature and the serial printout used when commissioning'],
  ]}},
  {tip: 'Only config.h changes between events. The PEN code page in this app builds a complete sketch with config.h already set from the planner.'},
 ]},
 { id: 'limits', t: 'Battery current limits', s: 'Why the car slows down when the pack is hot or empty', b: [
  {p: 'The PEN works out how much current the pack may supply (**DCL**) and accept (**CCL**) and sends both to the inverter in message 0x202. The limits taper linearly before they hit the floor:'},
  {table: {head: ['Limit', 'Full', 'Tapers', 'Floor'], rows: [
   ['DCL - hottest cell', '280 A', '48 to 55 degC', '10 A at 55 degC'], ['DCL - SOC', '280 A', '10 to 5 %', '10 A at 5 %'],
   ['DCL - min cell voltage', '280 A', '3.2 to 2.9 V', '10 A at 2.9 V'],
   ['CCL (regen) - hottest cell', '28 A', '44 to 45 degC', '1 A at 45 degC'], ['CCL - SOC', '28 A', '75 to 95 %', '1 A at 95 %'],
   ['CCL - max cell voltage', '28 A', '4.0 to 4.3 V', '1 A at 4.3 V']]}},
  {p: 'The temperature used is the hottest sensor on the BMS. On NU26 the thermistors sit on the bus bars, which read hotter than the cells under load - the team treats that reading as the cell temperature because the scrutineering sticker is there too.'},
  {tip: 'See Maths for the plots, and the Planner for how much MAX_POWER keeps the pack under 55 degC in Endurance.'},
 ]},
 { id: 'tc', t: 'Traction control', s: 'How the PEN stops wheelspin', b: [
  {p: 'Slip is the rear wheel speed (from motor rpm) versus the front wheel speed sensors: `slip = (rear - front) / max(rear, 10 kph)`. The PEN filters it and runs a PI controller that **cuts** torque when slip is above `TC_SLIP_TARGET`:'},
  {eq: String.raw`u = K_P\,(s - s^{*}) + \int K_I\,(s - s^{*})\,dt`},
  {list: ['The cut applies instantly; torque comes back no faster than `TC_RECOVERY_RATE` (600 Nm/s).',
          'It never cuts below `TC_MIN_TORQUE` (60 Nm) and is off below 6 kph and below 30 % throttle.',
          'The PEN models the inverter torque rate limit so the integral stops growing while a cut is still on its way (anti-windup).',
          'Regen TC drops regen to `TC_REGEN_TORQUE_CUT` when the rears lock up more than 5 % under braking.']},
  {p: 'The Planner searches `TC_SLIP_TARGET` for Accel on each grip level and tells you whether TC on or off is quicker.'},
 ]},
 { id: 'glossary', t: 'Glossary', s: 'Words you will hear around the car', b: [
  {table: {head: ['Term', 'Meaning'], rows: [
   ['AIR', 'Accumulator isolation relay - the contactors that connect the pack to the car'],
   ['APPS', 'Accelerator pedal position sensor (TPS1 + TPS2 on NU26)'],
   ['Back EMF', 'Voltage a spinning motor generates - used to align the resolver'],
   ['BSPD', 'Brake system plausibility device - cuts power under hard braking with high power'],
   ['CAN', 'Controller Area Network - the 2-wire bus every node talks on (500 kbit/s)'],
   ['CCL / DCL', 'Charge / discharge current limit sent to the inverter'],
   ['CM200DX', 'The Cascadia motor controller (inverter) on NU26'],
   ['DBC', 'CAN database file - decodes the messages (NU24.dbc)'],
   ['EEPROM', 'Settings stored in the inverter (set with the RMS GUI)'],
   ['Gamma_Adjust', 'Resolver angle offset in the inverter (degrees x 10)'],
   ['HV / LV', 'High voltage (tractive, above 60 V DC) / low voltage (12 V)'],
   ['IMD', 'Insulation monitoring device - checks HV is isolated from the chassis'],
   ['Iq / Id', 'Torque-producing / field current inside the inverter'],
   ['PEN', 'Pedal Electronic Node - the Teensy that turns pedal into torque commands'],
   ['POST', 'Power-on self test of the inverter'],
   ['Pre-charge', 'Charging the inverter capacitors through a resistor before the main AIR closes'],
   ['Regen', 'Using the motor as a generator to slow the car and recharge the pack'],
   ['Resolver', 'Rotor position sensor on the motor'],
   ['RTD', 'Ready to drive'],
   ['SOC', 'State of charge (%)'],
   ['TC', 'Traction control'],
   ['TSAL', 'Tractive system active light'],
   ['TSMS', 'Tractive system master switch'],
   ['VSM', 'Vehicle state machine inside the inverter'],
  ]}},
 ]},
];

const HOWTO = [
 { id: 'rmsgui', t: 'RMS GUI', s: 'Watch live inverter values, read faults, change EEPROM settings', b: [
  {p: '**RMS GUI** is Cascadia\'s Windows program for the CM200. It talks over **RS-232** (not CAN). Use it to watch values live, check and clear faults, download diagnostic data after a fault and program the EEPROM (all inverter settings, including the resolver Gamma_Adjust).'},
  {h: 'You need'},
  {list: ['Windows laptop', 'USB to RS-232 adapter - Cascadia recommends a **galvanically isolated** one',
          'The firmware folder `GEN5_CC_CM_20250514_6533` (in HVPS Directory > MC > BW_Software). It has `RMS GUI 148.exe`, the defsyms file that matches the car\'s firmware and the NU26 EEPROM files',
          '12 V on the car. HV is not needed']},
  {h: 'Connect'},
  {table: {head: ['CM200 pin (48-pin connector)', 'Signal', 'DB9 pin'], rows: [
   ['F4', 'RS232_GND', '5'], ['G4', 'RS232_RXD (inverter receive)', '3'], ['H4', 'RS232_TXD (inverter transmit)', '2']]}},
  {steps: [
   {t: 'First time only', b: 'Run `gtk+-2.8.9-setup-1.exe` (MC > BW_Software) and **reboot**.'},
   {t: 'Power up', b: 'Turn on LV. Do not have the program-enable link fitted (that is only for C2Prog).'},
   {t: 'Open the GUI', b: 'Run `RMS GUI 148.exe` **from inside the 6533 folder**. It searches the COM ports itself. The title bar shows the firmware date code - it must be 20250513. "Error locating the default symbols file" means the GUI and the inverter firmware do not match.'},
   {t: 'Watch values', b: 'Memory View: pick a symbol from the list, press Add, tick **Continuous Refresh**. Values showing ???? need continuous refresh on.'},
   {t: 'Faults', b: 'Check Faults shows what is active; Clear Faults clears them. **Download Diag Data first** if you want to know why it faulted - clearing or cycling LV loses it.'},
   {t: 'Change a setting', b: 'EEPROM View: **Save to File first** (backup), click the value, type the new one, Enter, then **Program EEPROM**. The inverter goes to VSM_State 15 - cycle LV power.'},
  ]},
  {tip: 'The current car EEPROM is NU26_shudder (23/11/26). Load it with Load EEPROM Values, then Program EEPROM, to put an inverter back to the known-good settings. Files are in Docs > NU26 files.'},
  {warn: 'Only one program can hold the COM port. Close Realterm, C2Prog or any serial monitor before opening the GUI.'},
 ]},
 { id: 'c2prog', t: 'C2Prog', s: 'Flash new firmware into the inverter', b: [
  {p: '**C2Prog** loads firmware (.hex) into the CM200. It is **only** for firmware - EEPROM settings such as Gamma_Adjust are changed in the RMS GUI. Reflashing within the same firmware family keeps the EEPROM, but save it first anyway.'},
  {h: 'You need'},
  {list: ['The same RS-232 lead as the RMS GUI', 'A link from **H2 (/PROG)** to **RS232_GND** (DB9 pin 5) - fitted only while flashing',
          'C2Prog 2.2.4 (MC > BW_Software)', 'The hex file: NU26 uses motor type 128, which is in **Group_2** - `GEN5_CC_CM_20250513_6533_Group_2.hex`']},
  {steps: [
   {t: 'Back up', b: 'Save the EEPROM in the RMS GUI (EEPROM View > Save to File). Close the GUI.'},
   {t: 'Set up C2Prog', b: 'Expand Programming Configuration. Configure Ports > Scan Ports and pick the COM port. Target: **28375,7,9D-CPU01**, options **20MHz (Gen 5 / CM200)**. Tick Smart Selector. Select File > the Group_2 .hex.'},
   {t: 'Enter boot mode', b: 'LV **off**. Fit the /PROG link (H2 to RS232_GND). LV **on**. The inverter only checks /PROG at power-up.'},
   {t: 'Program', b: 'Click Program and wait for it to finish. Click OK.'},
   {t: 'Back to normal', b: 'LV off, **remove the /PROG link**, LV on. Open the RMS GUI and check the date code in the title bar.'},
   {t: 'Check the EEPROM', b: 'If POST shows "EEPROM Update Required", new parameters were added - review them, Program EEPROM, cycle LV.'},
  ]},
 ]},
 { id: 'diag', t: 'Diagnostic data and DiagDataViewer', s: 'See the 13 ms before a fault', b: [
  {p: 'The CM200 records 18 variables (phase currents, DC voltage, resolver angle, current commands, fault words) every PWM cycle in a 160-record ring buffer - about 13 ms at 12 kHz - and freezes it 5 records after a fault.'},
  {steps: [
   {t: 'Straight after the fault', b: 'Do not clear faults or turn LV off - that erases the buffer.'},
   {t: 'Download', b: 'RMS GUI > Memory View > **Download Diag Data**. Name the file with the date and what happened (e.g. `20261109 Overcurrent (140-180)`). It can take a few minutes and look frozen - let it finish.'},
   {t: 'Look at it', b: 'Open the file in **DiagDataViewer.exe** (MC > Dataviewer), or in this app: Faults > NU26 captures > Open a file.'},
   {t: 'File it', b: 'Save it in HVPS Directory > MC > CM200 Diag Files > DX (NU26) so the history stays together.'},
  ]},
  {tip: 'A capture whose fault words are all zero was taken after the buffer was cleared - it shows normal running, not the fault.'},
 ]},
 { id: 'arduino', t: 'Arduino IDE and the PEN', s: 'Change settings and flash the pedal node', b: [
  {p: 'The PEN is a **Teensy 4.0**. The code is an Arduino sketch (one folder, several tabs). Settings live in `config.h`.'},
  {h: 'You need'},
  {list: ['Arduino IDE 2 with **Teensyduino** (Teensy 4.0 board support)', 'The **NU24_CAN** library in your Arduino libraries folder (from the team GitHub) - the sketch will not compile without it',
          'Micro-USB cable to the PEN Teensy', 'The sketch - from PEN Code > Working Code, or built for an event on this app\'s PEN code page']},
  {steps: [
   {t: 'Open', b: 'Unzip the sketch. Open the .ino whose name matches the folder (Arduino needs them to match - the app does this for you).'},
   {t: 'Check config.h', b: 'Make sure the values are the ones you want - the app puts the event, conditions and date at the top.'},
   {t: 'Board', b: 'Tools > Board > Teensy 4.0. USB Type: Serial.'},
   {t: 'Upload', b: 'Connect the USB and press Upload. If it does not find the board, press the button on the Teensy.'},
   {t: 'Check it', b: 'Serial Monitor at 9600 baud: V6.6 prints `Max Motor Torq`, `Regen Torq` and `Low Torque` every 100 ms - confirm they match.'},
  ]},
  {warn: 'Flashing the PEN with the inverter powered stops message 0x0C0. After 3 s the inverter declares **CAN Command Message Lost** - expect to clear faults, or flash with the inverter off.'},
 ]},
 { id: 'can', t: 'CAN tools', s: 'Look at the bus with a USB-CAN adapter', b: [
  {p: 'NU26 runs **500 kbit/s, 11-bit IDs**. Two 120 Ohm terminators are needed on the bus (one at each end).'},
  {list: ['**Kvaser** (CanKing) or **PCAN** adapters both work; C2Prog also supports them.',
          'Load NU24.dbc to decode messages (Docs > NU26 files). The CAN page in this app has every message and signal.',
          'CM200 CAN pins: A2 CANA_H, B2 CANA_L, D2 CAN_GND (isolated - not 12 V ground). C2 to A2 adds the inverter\'s internal terminator.',
          'Inverter messages are at the 0xA0 offset (0x0A0-0x0B1); the PEN commands it on 0x0C0 and sends battery limits on 0x202.',
          '**On a MacBook, or the team adapter is in use?** The team USB-CAN adapter and its software are Windows-only. The PEN bench tester rig works instead: a spare Teensy with a CAN transceiver reads and sends messages and passes them to MATLAB (`PEN_Test.m`) over USB serial, so it runs on a Mac.']},
 ]},
 { id: 'motec', t: 'MoTeC data', s: 'Logged channels for tuning and the models', b: [
  {p: 'The **MoTeC C125** dash logs the CAN channels defined in the DBC (imported into Dash Manager). Logs exported as CSV are what the MATLAB models and this app\'s planner were built from (Simulation > Endurance Strategy > NU26 CSV\'s, PEN > MoTeC CSV files).'},
  {list: ['Name logs `Driver_Track_Event_DD_MM_YY` so the model import can find them.',
          'MoTeC samples too slowly to see a phase over-current spike - use the inverter diag data for that.']},
 ]},
 { id: 'matlab', t: 'MATLAB models', s: 'The Simple Models behind the planner', b: [
  {p: 'Simulation > Endurance Strategy > Simple Models holds the MATLAB scripts. `plan_event.m` is the same planner as this app (the app is a line-for-line port, checked against MATLAB). Other useful scripts:'},
  {table: {head: ['Script', 'Use'], rows: [
   ['plan_event.m', 'config.h settings for an event'], ['run_tests', 'All model checks (thermal, lap, regen, endurance, event)'],
   ['step4_thermal.m', 'Fits the pack heating factor to logged stints'], ['step5_lap.m / step5b_endurance.m', 'Lap replay and 22 km endurance sim'],
   ['step5c_regen.m / step5d_liftLater.m', 'Regen torque and driver lift-off studies'], ['TC Tuning > TC_Tuning_Simple.m', 'Launch and TC model']]}},
 ]},
];

const RESOLVER = {
 intro: [
  {p: 'The inverter needs to know exactly where the rotor magnets are to make torque. The resolver tells it the shaft angle; **Gamma_Adjust** is the offset between the resolver angle and the magnets. If it is wrong the inverter puts current in the wrong place - less torque, more current, and on NU26 phase **over-current faults** at low speed and high torque.'},
  {p: 'Calibrate it after replacing or re-fitting the motor, resolver, phase cables or the inverter, or if over-current faults appear. The motor must be connected to the inverter.'},
  {table: {head: ['NU26 history', 'Gamma_Adjust_EEPROM'], rows: [['15/10/26 (NU26_EEPROMS)', '-1944'], ['23/11/26 (NU26_shudder, current)', '-2065']]}},
 ],
 steps: [
  {t: 'Get set up', b: 'Car on stands, **rear wheels off**. HV **off** (tractive system isolated). LV **on** so the inverter talks. Laptop on the RMS GUI over RS-232 (see How-to > RMS GUI). Drill with the hub adapter on one rear hub. Two people: one spinning, one on the laptop.'},
  {warn: 'The motor generates voltage on the HV side while it spins, even with the battery off: about 68 V DC at 1000 motor rpm. Keep the motor between **525 and 850 rpm** (use the calculator below) so it stays under 60 V, keep hands off the HV connectors, and follow the team HV procedure.'},
  {t: 'Add the watch items', b: 'In Memory View add: `Gamma_Adjust_(Deg)_x_10`, `Delta_Resolver_In_Fil_(Deg)_x_10`, `Feedback_Speed_(RPM)`, `Voltage_Feedback_Speed_(RPM)`, `Gamma_Resolver_(Deg)_x_10`. Tick **Continuous Refresh**.'},
  {t: 'Check the resolver by hand', b: 'Turn the hub slowly. `Gamma_Resolver` should count up steadily through 0-3600 and wrap back to 0. If it goes backwards for the motor\'s forward direction, sticks or jumps, the resolver wiring is wrong - stop and check it.'},
  {t: 'Spin it with the drill', b: 'Hold a steady speed so `Feedback_Speed` reads **525-850 rpm** (hub about 160-260 rpm). Below 525 rpm the inverter does not calculate the delta angle for this motor (10500 / 20 poles).'},
  {t: 'Check speed agreement', b: '`Voltage_Feedback_Speed` (from back EMF) must have the **same sign and about the same size** as `Feedback_Speed` (from the resolver). If not, the resolver and phases disagree - see the wiring checks below.'},
  {t: 'Read the delta angle', b: 'Note `Delta_Resolver_In_Fil_(Deg)_x_10` once it is steady (moving less than about 20 counts). Note the **sign of Feedback_Speed** too: the target is **+900** if it is positive, **-900** if negative. On NU26 car-forward is the inverter\'s reverse direction (`MOTOR_FORWARD_DIR 0`), so spinning the wheels the way the car drives forwards should read negative.'},
  {t: 'Work out the new Gamma', b: 'Put the current Gamma_Adjust, your delta reading(s) and the speed sign into the calculator below. Rule: **new Gamma = current Gamma + (delta - target)** - raising Gamma lowers the delta.'},
  {t: 'Try it live', b: 'Type the new value into `Gamma_Adjust_(Deg)_x_10` in the Memory View (this changes it until power off). Spin again and re-read the delta. Repeat until it reads target **within +/- 7** (0.7 degrees).'},
  {t: 'Save it', b: 'EEPROM View: set `Gamma_Adjust_EEPROM_(Deg)_x_10` to the final value > **Program EEPROM** > **Save to File** (name it with the date, e.g. NU26_resolver_DD_MM_YY). This is done in the RMS GUI - C2Prog is only for firmware.'},
  {t: 'Power cycle and confirm', b: 'Cycle LV, reconnect the GUI, spin again and confirm the delta still reads the target with the EEPROM value.'},
  {t: 'HV spin test', b: 'Follow the team spin-test procedure: wheels still off, low torque, watch for faults and smooth running. '},
 ],
 trouble: [
  ['Delta stays near 0 or keeps changing', 'Motor phases and resolver disagree. Cascadia: swap two motor phases **or** swap both SIN wires with both COS wires. Get the HVPS lead before touching HV cables.'],
  ['Gamma_Resolver goes backwards or does not change', 'Resolver wiring fault (SIN/COS pairs, excitation, broken wire).'],
  ['Feedback_Speed and Voltage_Feedback_Speed have opposite signs', 'Resolver direction does not match the phase order - see the wiring table.'],
  ['Magnitudes do not match', 'Pole count / motor type wrong. NU26 must be Motor_Type_EEPROM 128 (EMRAX 228 MV, 5X resolver).'],
  ['No delta value at all', 'Motor too slow (under 525 rpm), or the inverter is enabled - it only measures back EMF while disabled.'],
  ['Resolver fault in the GUI', 'Check the plug, excitation wires (E1/F1) and the shield on G1 (isolated ground, not chassis).'],
 ],
 wiring: {
  pins: [['A1', '/SIN', 'Sine -', 'S4 blue'], ['B1', 'SIN', 'Sine +', 'S2 yellow'], ['C1', '/COS', 'Cosine -', 'S3 black'],
         ['D1', 'COS', 'Cosine +', 'S1 red'], ['E1', 'EXC', 'Excitation out', 'R1 red/white'], ['F1', '/EXC', 'Excitation return', 'R2 yellow/white'],
         ['G1', 'GND', 'Shield (isolated - not chassis)', 'Shield']],
  note: 'Pin names from the CM200 hardware manual; colours from the Tamagawa drawing (COS = S1-S3, SIN = S2-S4, excitation R1-R2). NU26 loom colours may differ - the team sheet below used its own.',
  sheet: [ // resolver checking.xlsx - observed RPM sign and delta for each lead arrangement
   ['EXC+ E1, EXC- F1', 'cos+', 'cos-', 'sin+', 'sin-', 'pos', '0'], ['', 'cos-', 'cos+', 'sin+', 'sin-', 'neg', '900'], ['', 'cos-', 'cos+', 'sin-', 'sin+', 'pos', '0'],
   ['', 'cos+', 'cos-', 'sin-', 'sin+', 'neg', '900'], ['', 'sin+', 'sin-', 'cos+', 'cos-', 'neg', '-900'], ['', 'sin-', 'sin+', 'cos+', 'cos-', 'pos', '0'],
   ['', 'sin-', 'sin+', 'cos-', 'cos+', 'neg', '-900'], ['', 'sin+', 'sin-', 'cos-', 'cos+', 'pos', '0'],
   ['EXC+ F1, EXC- E1', 'cos-', 'cos+', 'sin+', 'sin-', 'neg', '900'], ['', 'cos+', 'cos-', 'sin+', 'sin-', 'pos', '0'], ['', 'cos+', 'cos-', 'sin-', 'sin+', 'neg', '900'],
   ['', 'cos-', 'cos+', 'sin-', 'sin+', 'pos', '0'], ['', 'sin-', 'sin+', 'cos-', 'cos+', 'neg', '-900']],
  sheetHead: ['Excitation', 'A1', 'B1', 'C1', 'D1', 'RPM sign', 'Delta in fil'],
 },
};

// Maths text - the plots are drawn live from the same functions the planner uses
const MATHS = [
 { id: 'torque', t: 'Torque limit vs speed', s: 'Ramp, power limit and battery limit', eq: [
   String.raw`v = \frac{60\,\pi D\, n}{1000\,G}\ \ \text{kph}`,
   String.raw`T_{ramp} = T_{low} + \frac{v - v_s}{v_e - v_s}\,(T_{max} - T_{low})`,
   String.raw`T_{power} = \frac{P_{max}}{\omega}`, String.raw`T_{DCL} \approx \frac{I_{DCL}\,V_{pack}}{\omega}`,
   String.raw`T_{limit} = \min\left(T_{ramp},\ T_{power},\ T_{DCL}\right)`],
   where: [['D, G', 'tyre diameter 0.4064 m, gear ratio 46/14'], ['T_low, T_max', 'LOW_TORQUE, MAX_MOTOR_TORQUE'], ['v_s, v_e', 'TORQUE_RAMP_START, TORQUE_RAMP_END'], ['P_max', 'MAX_POWER'], ['n, ω', 'motor speed (rpm, rad/s)']],
   p: 'The ramp holds torque down at low speed where the NU26 over-current faults happened; the power limit takes over at high speed. Drag the sliders to see where each one sets the limit.' },
 { id: 'pedal', t: 'Pedal map and regen', s: 'Throttle % to torque', eq: [
   String.raw`T = \frac{APPS - Z}{95 - Z}\,T_{max} \qquad (APPS \ge Z)`,
   String.raw`T_{regen} = T_{regen,max}\,\frac{Z - a}{Z}`, String.raw`a = \begin{cases} 0 & APPS \le 2.5\,\% \\ APPS & \text{otherwise} \end{cases}`],
   where: [['Z', 'ZERO_TORQUE_APPS = 5 %'], ['T_regen,max', 'MAX_REGEN_TORQUE'], ['2.5 %', 'APPS_FLOOR'], ['', 'regen is off below 5 kph']],
   p: 'Lifting fully gives full regen; the first few percent of pedal blends regen into drive.' },
 { id: 'limits', t: 'Battery current limits', s: 'DCL and CCL vs temperature and SOC', eq: [
   String.raw`I_{DCL,T} = 10 + 270\,\frac{55 - T_{hot}}{7}`, String.raw`I_{DCL,SOC} = 10 + 270\,\frac{SOC - 5}{5}`,
   String.raw`I_{CCL,T} = 1 + 27\,\frac{45 - T_{hot}}{1}`, String.raw`I_{CCL,SOC} = 1 + 27\,\frac{95 - SOC}{20}`,
   String.raw`I_{DCL} = \min\left(I_{DCL,T},\, I_{DCL,SOC},\, I_{DCL,V}\right)`,
   String.raw`I_{CCL} = \min\left(I_{CCL,T},\, I_{CCL,SOC},\, I_{CCL,V}\right)`],
   where: [['T_hot', 'hottest BMS sensor (bus bars), °C'], ['SOC', 'state of charge, %'], ['I_DCL,V / I_CCL,V', 'same taper on min / max cell voltage'], ['limits', 'DCL 10 to 280 A, CCL 1 to 28 A']],
   p: 'In the models the hottest sensor reads 4 °C above the cell: T_hot = T_cell + 4.' },
 { id: 'battery', t: 'Battery model', s: 'Open-circuit voltage and internal resistance', eq: [
   String.raw`V_{oc} = 108\ V_{cell}(SOC)`,
   String.raw`R(T) = R_{45} + k_R\,(T - 45)`,
   String.raw`P = I\,(V_{oc} - I R)`, String.raw`I = \frac{V_{oc} - \sqrt{V_{oc}^{2} - 4 R P}}{2R}`,
   String.raw`\dot Q = I^{2} R`, String.raw`SOC_{k+1} = SOC_k - \frac{I\,\Delta t}{3600 \times 14\ \text{Ah}}`],
   where: [['V_cell(SOC)', 'cell rest voltage from the logs'], ['R_45, k_R', 'pack resistance at 45 °C and its slope'], ['P', 'DC power at the pack']],
   p: 'Solving the quadratic gives the pack current for a demanded power - sag and heating both grow quickly at high power and low SOC.' },
 { id: 'thermal', t: 'Pack heating', s: 'Why endurance needs a power cap', eq: [
   String.raw`C\,\frac{dT}{dt} = k_{heat}\,I^{2} R - hA\,(T - T_{amb})`,
   String.raw`k_{heat} = 1.88, \quad hA = 0`],
   where: [['C', 'pack heat capacity'], ['k_heat', 'fitted to logged stints (2.0 °C RMS error)'], ['hA = 0', 'no active cooling - it only heats while driving']],
   p: 'Heat grows with current squared, so halving power roughly quarters the heating. The planner sweeps MAX_POWER and keeps the hottest sensor below the 55 °C current floor.' },
 { id: 'lap', t: 'Lap replay and endurance', s: 'How the planner drives 22 km', eq: [
   String.raw`v_{i+1}^{2} = v_i^{2} + 2\,a_i\,\Delta s`, String.raw`v_{i+1} \le v_{log,\,i+1}`,
   String.raw`a = \frac{F_{motor} - \tfrac12 \rho\, C_dA\, v^{2} - C_{rr}\, m g}{m}`,
   String.raw`P_{dc} = \frac{P_{wheel}}{k_{drive}} - T_{regen}\,\omega\,\eta_{regen}`,
   String.raw`\text{points} = S_{endurance}(t) + S_{efficiency}(t,\ E)`],
   where: [['v_log', 'logged speed - keeps the driver’s braking points'], ['k_drive', 'drive efficiency fitted to the logs'], ['S', 'FSAE scoring formulas, field assumed']],
   p: 'Each lap of logged autocross driving is replayed with the chosen limits, the pack current and heat are worked out, and the next lap starts from the new temperature and SOC.' },
 { id: 'launch', t: 'Launch and traction control', s: 'The 1 ms accel model', eq: [
   String.raw`\kappa = \frac{v_w - v}{\max(v,\ 1)}`,
   String.raw`F_x = F_{grip}(v)\,\tanh\!\left(\frac{\kappa}{0.08}\right) f(\kappa)`, String.raw`f(\kappa) = 1 - d\ \operatorname{clamp}\!\left(\frac{|\kappa| - 0.15}{0.5}\right)`,
   String.raw`u = K_P\,e + \sum K_I\,e\,\Delta t`, String.raw`e = s_{filt} - s^{*}`,
   String.raw`\left|\dot T_{inv}\right| \le 1.67\ \text{Nm/ms}`, String.raw`\tau_{delay} = 35\ \text{ms}`],
   where: [['κ', 'rear slip ratio'], ['F_grip', 'High 1.0, Medium 0.8, Low 0.6 of 2650 N'], ['d', 'grip drop past the peak'], ['u', 'TC torque cut']],
   p: 'The model matches the no-TC accel runs from the 22/11 test day within 0.06 s.' },
 { id: 'resolver', t: 'Resolver and back EMF', s: 'The numbers behind the calibration', eq: [
   String.raw`n_{motor} = \tfrac{46}{14}\ n_{hub}`,
   String.raw`V_{dc} = \sqrt{2} \times 0.0478\ n_{motor}`, String.raw`V_{dc} = 0.0676\ \text{V/rpm} \times n_{motor}`,
   String.raw`n_{min} = \frac{10500}{\text{poles}} = \frac{10500}{20} = 525\ \text{rpm}`,
   String.raw`\Gamma_{new} = \Gamma + (\delta - \delta^{*})`, String.raw`\delta^{*} = \pm 900`],
   where: [['0.0478', 'EMRAX 228 MV, Vrms line-to-line per rpm'], ['Γ', 'Gamma_Adjust (deg × 10)'], ['δ', 'Delta_Resolver_In_Fil (deg × 10)']],
   p: 'Between 525 and 850 motor rpm the delta angle is readable and the generated DC voltage stays below 60 V.' },
];

// Diagrams (inline SVG, themed by the page CSS: .bx box, .hv high voltage, .cn CAN, .me mechanical)
const SVGS = {
 system: `<svg viewBox="0 0 360 262" class="dia">
  <text x="6" y="13" class="dl">HIGH VOLTAGE</text>
  <rect class="bx" x="6" y="22" width="78" height="54" rx="5"/><text x="45" y="41" class="bt">Tractive</text><text x="45" y="54" class="bt">battery</text><text x="45" y="68" class="bs">108S1P, 454 V</text>
  <rect class="bx" x="100" y="22" width="62" height="54" rx="5"/><text x="131" y="45" class="bt">HIP</text><text x="131" y="60" class="bs">fuses, TSAL</text>
  <rect class="bx hi" x="178" y="22" width="78" height="54" rx="5"/><text x="217" y="41" class="bt">CM200DX</text><text x="217" y="55" class="bs">inverter</text><text x="217" y="68" class="bs">DC to 3-phase</text>
  <rect class="bx hi" x="272" y="22" width="82" height="54" rx="5"/><text x="313" y="41" class="bt">EMRAX 228</text><text x="313" y="55" class="bs">motor and</text><text x="313" y="68" class="bs">5X resolver</text>
  <path class="hv" d="M84 49H100M162 49H178M256 49H272"/>
  <path class="me" d="M313 76V100"/><rect class="bx" x="272" y="100" width="82" height="36" rx="5"/><text x="313" y="115" class="bt">Chain 46:14</text><text x="313" y="129" class="bs">rear wheels</text>
  <text x="6" y="160" class="dl">CAN 500 KBIT/S</text>
  <path class="cn" d="M6 180H354"/>
  <path class="cn" d="M217 76V180"/>
  <rect class="bx" x="6" y="204" width="62" height="48" rx="5"/><text x="37" y="224" class="bt">BMS</text><text x="37" y="239" class="bs">Batrium</text>
  <rect class="bx hi" x="76" y="204" width="80" height="48" rx="5"/><text x="116" y="224" class="bt">PEN</text><text x="116" y="239" class="bs">pedals, torque</text>
  <rect class="bx" x="164" y="204" width="62" height="48" rx="5"/><text x="195" y="224" class="bt">Dash</text><text x="195" y="239" class="bs">RTD button</text>
  <rect class="bx" x="234" y="204" width="58" height="48" rx="5"/><text x="263" y="224" class="bt">MoTeC</text><text x="263" y="239" class="bs">C125 logger</text>
  <rect class="bx" x="300" y="204" width="54" height="48" rx="5"/><text x="327" y="224" class="bt">Other</text><text x="327" y="239" class="bs">nodes</text>
  <path class="cn" d="M37 180V204M116 180V204M195 180V204M263 180V204M327 180V204"/>
 </svg>`,
 torqueflow: `<svg viewBox="0 0 360 232" class="dia">
  <defs><marker id="ta" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah"/></marker></defs>
  <rect class="bx" x="6" y="18" width="74" height="48" rx="5"/><text x="43" y="38" class="bt">Pedals</text><text x="43" y="53" class="bs">TPS1/2, brakes</text>
  <rect class="bx hi" x="106" y="10" width="96" height="146" rx="6"/><text x="154" y="29" class="bt">PEN</text>
  <text x="154" y="48" class="bs">plausibility</text><text x="154" y="62" class="bs">RTD gate</text><text x="154" y="76" class="bs">pedal map</text>
  <text x="154" y="90" class="bs">torque ramp</text><text x="154" y="104" class="bs">power, DCL limits</text><text x="154" y="118" class="bs">traction control</text>
  <text x="154" y="142" class="bs">every 10 ms</text>
  <rect class="bx hi" x="246" y="10" width="108" height="96" rx="6"/><text x="300" y="44" class="bt">CM200DX</text><text x="300" y="60" class="bs">torque rate limit</text><text x="300" y="73" class="bs">Id/Iq control</text><text x="300" y="86" class="bs">12 kHz PWM</text>
  <rect class="bx" x="246" y="134" width="108" height="42" rx="5"/><text x="300" y="152" class="bt">EMRAX 228</text><text x="300" y="166" class="bs">chain to rear wheels</text>
  <rect class="bx" x="6" y="176" width="100" height="48" rx="5"/><text x="56" y="196" class="bt">BMS</text><text x="56" y="211" class="bs">SOC, temps, volts</text>
  <path class="cn" d="M80 42H104" marker-end="url(#ta)"/>
  <path class="cn" d="M202 30H244" marker-end="url(#ta)"/><text x="223" y="25" class="bl">0x0C0</text>
  <path class="cn" d="M202 62H244" marker-end="url(#ta)"/><text x="223" y="57" class="bl">0x202</text>
  <path class="cn" d="M246 94H204" marker-end="url(#ta)"/><text x="223" y="89" class="bl">0x0A5</text>
  <path class="cn" d="M106 200H154V158" marker-end="url(#ta)"/>
  <path class="hv" d="M300 106V134"/>
  <text x="223" y="107" class="bl">speed</text>
 </svg>`,
};
