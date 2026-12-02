// NU26 EVENT PLANNER - JavaScript port of plan_event.m and the Simple Models it uses (PEN_ECU_V6.6)
// Tim Kerr - NURacing HVPS. Line-for-line with the MATLAB (same names, same maths); checked against MATLAB
// outputs before release. Parameters and the 12 flat-out laps (13/11 SMSP autocross, Zak + TimK) are
// exported from params_NU26.m / lapTrace.m.
'use strict';

// ---------------- Battery (batteryOCV, batteryR, batteryRint, simBattery)
function batteryOCV(p, soc) {
  soc = Math.min(Math.max(soc, 0), 1);
  const x = 100 * soc, i = Math.min(Math.floor(x), 99), f = x - i;
  return p.Ns * (p.ocvCell[i] * (1 - f) + p.ocvCell[i + 1] * f);
}
function batteryR(p, T) {
  T = Math.min(Math.max(T, p.RTrange[0]), p.RTrange[1]);
  return p.R45 + p.kR * (T - 45);
}
function batteryRint(Pdc, Voc, R) {
  const disc = Voc * Voc - 4 * R * Pdc;
  if (disc < 0) throw new Error('Pdc above the pack maximum');
  const I = (Voc - Math.sqrt(disc)) / (2 * R);
  return { I, Vt: Voc - I * R, Pheat: I * I * R };
}
function simBattery(p, t, Pdc, soc0, Tcell) {
  const N = t.length, R = batteryR(p, Tcell);
  const soc = new Array(N), I = new Array(N); soc[0] = soc0;
  let Eterm = 0, Q = 0;
  for (let k = 0; k < N; k++) {
    const Voc = batteryOCV(p, soc[k]);
    const b = batteryRint(Pdc[k], Voc, R); I[k] = b.I;
    if (k < N - 1) {
      const dt = t[k + 1] - t[k];
      soc[k + 1] = soc[k] - b.I * dt / (3600 * p.Ah);
      Eterm += b.Vt * b.I * dt;
      Q += b.Pheat * dt;
    }
  }
  return { soc, I, Eterm: Eterm / 3.6e6, Q };
}

// ---------------- Thermal and PEN limits (thermalStep, currentLimitsPEN)
function thermalStep(p, T, Pheat, dt, Tamb) {
  return T + dt / p.Cth * (p.kHeat * Pheat - p.hA * (T - Tamb));
}
function currentLimitsPEN(p, Thot, soc) {
  const S = 100 * soc;
  const DCL_T = p.DCLmin + (p.DCLmax - p.DCLmin) * (p.T_derateEnd - Thot) / (p.T_derateEnd - p.T_derateStart);
  const DCL_S = p.DCLmin + (p.DCLmax - p.DCLmin) * (S - p.SOC_LOW) / p.SOC_LOWRange;
  const DCL = Math.max(Math.min(p.DCLmax, DCL_T, DCL_S), p.DCLmin);
  const CCL_T = p.CCLmin + (p.CCLmax - p.CCLmin) * (p.T_chargeMax - Thot) / p.T_chargeRange;
  const CCL_S = p.CCLmin + (p.CCLmax - p.CCLmin) * (p.SOC_HIGH - S) / p.SOC_HIGHRange;
  const CCL = Math.max(Math.min(p.CCLmax, CCL_T, CCL_S), p.CCLmin);
  return { DCL, CCL };
}

// ---------------- Vehicle (roadLoad, motorTorqueLimit, vehicleAccel, replayLap)
function roadLoad(p, v) { return 0.5 * p.rho * p.CdA * v * v + p.Crr * p.m * p.g; }
function motorTorqueLimit(p, v) {
  const w = Math.max(v, 0.1) * p.G / p.r;
  return Math.min(p.Tmax, p.MAX_POWER / w);
}
function vehicleAccel(p, Tm, v) {
  let F = Tm >= 0 ? Tm * p.G * p.eta_dt / p.r : Tm * p.G / (p.r * p.eta_dt);
  F = Math.min(F, p.a_max * p.m * p.g);
  let a = (F - roadLoad(p, v)) / p.m;
  if (v <= 0 && a < 0) a = 0;
  return a;
}
function replayLap(p, s, vlog) {
  const n = s.length, v = new Array(n); v[0] = vlog[0];
  for (let i = 0; i < n - 1; i++) {
    const ds = s[i + 1] - s[i];
    const a = vehicleAccel(p, motorTorqueLimit(p, v[i]), v[i]);
    v[i + 1] = Math.min(Math.sqrt(Math.max(v[i] * v[i] + 2 * a * ds, 0)), vlog[i + 1]);
  }
  const dt = new Array(n - 1); let T = 0;
  for (let i = 0; i < n - 1; i++) { dt[i] = (s[i + 1] - s[i]) / Math.max((v[i] + v[i + 1]) / 2, 0.5); T += dt[i]; }
  return { v, dt, T };
}

// ---------------- Regen and lap power (regenTorque, lapPowerRegen - 'adapt' driver)
function regenTorque(p, apps, v) {
  const Z = p.ZERO_TORQUE_APPS;
  const a = apps <= p.APPS_FLOOR ? 0 : apps;
  let T = p.MAX_REGEN_TORQUE * (Z - a) / Z;
  if (apps >= Z || v * 3.6 <= 5) T = 0;
  return Math.min(T, p.TregenCap);
}
function lapPowerRegen(p, s, v, apps, Tpen) {
  const n = s.length - 1, Pdc = new Array(n), dt = new Array(n);
  for (let i = 0; i < n; i++) {
    const ds = s[i + 1] - s[i];
    const vm = Math.max((v[i] + v[i + 1]) / 2, 0.5);
    dt[i] = ds / vm;
    const a = (v[i + 1] * v[i + 1] - v[i] * v[i]) / (2 * ds);
    const Pw = (p.m * a + roadLoad(p, vm)) * vm;
    const w = vm * p.G / p.r;
    let Treg = regenTorque(p, (apps[i] + apps[i + 1]) / 2, vm);
    const Preg = Treg * w / p.eta_dt;
    Treg = Treg * Math.min(1, Math.max(-Pw, 0) / Math.max(Preg, 2.220446049250313e-16));
    if (Tpen >= p.T_chargeMax) Treg = 0;
    Pdc[i] = Math.max(Pw, 0) / p.kDrive - Treg * w * p.etaRegen;
  }
  return { Pdc, dt };
}

// ---------------- Endurance loop (simEndurance - torque regen, 'adapt' driver)
function simEndurance(p, laps, nLaps, T0, soc0) {
  let T = T0, soc = soc0; const r = [];
  for (let k = 0; k < nLaps; k++) {
    const lap = laps[k % laps.length];
    const Thot = T + p.dTmax;
    const { DCL, CCL } = currentLimitsPEN(p, Thot, soc);
    const R = batteryR(p, T), Vt = batteryOCV(p, soc) - DCL * R;
    const q = Object.assign({}, p, { MAX_POWER: Math.min(p.MAX_POWER, DCL * Vt * p.kDrive / p.eta_dt) });
    const rep = replayLap(q, lap.s, lap.v);
    const lp = lapPowerRegen(q, lap.s, rep.v, lap.apps, Thot);
    const Voc0 = batteryOCV(p, soc);
    const Pdc = lp.Pdc.map(x => Math.max(x, -CCL * Voc0));
    const tt = [0]; for (let i = 0; i < lp.dt.length; i++) tt.push(tt[i] + lp.dt[i]);
    const b = simBattery(p, tt, Pdc.concat([0]), soc, T);
    T = thermalStep(p, T, b.Q / rep.T, rep.T, T);
    soc = b.soc[b.soc.length - 1];
    let I2 = 0; for (let i = 0; i < lp.dt.length; i++) I2 += b.I[i] * b.I[i] * lp.dt[i];
    r.push({ t: rep.T, E: b.Eterm, T, Thot: T + p.dTmax, soc, Irms: Math.sqrt(I2 / rep.T), DCL, CCL });
  }
  return r;
}

// ---------------- Scoring (scoreEndurance, scoreEfficiency)
function scoreEndurance(T, Tmin) {
  const Tmax = 1.45 * Tmin;
  let St = 250 * ((Tmax / T) - 1) / ((Tmax / Tmin) - 1);
  if (T >= Tmax) St = 0;
  return St + 25;
}
function scoreEfficiency(T, E, Tmin, Emin, EFmax, distKm) {
  const Elim = 20.02 / 0.65 / 100 * distKm;
  const EF = (Tmin / T) * (Emin / E), EFmin = (1 / 1.45) * (Emin / Elim);
  let S = 100 * (EF - EFmin) / (EFmax - EFmin);
  if (T > 1.45 * Tmin || E > Elim) S = 0;
  return Math.min(Math.max(S, 0), 100);
}

// ---------------- Launch (launchSim, bestLaunch)
function launchSim(tc, car) {
  const dt = 0.001, N = Math.round(8.0 / dt);
  const rpmToKph = Math.PI * 16 * 0.0254 * 60 / 1000 / (46 / 14);
  let v = 0, vw = 0, x = 0;
  const vwHistory = new Float64Array(N), cmdHistory = new Float64Array(N);
  let frontKph = 0, rearKph = 0, motorKph = 0;
  let slipFilt = 0, integral = 0, cut = 0, baseTorque = 0, torqueCmd = 0, invTorqueEst = 0;
  let invTorque = 0, motorTorque = 0;
  const marks = [10, 20, 40, 60, 75], times = [NaN, NaN, NaN, NaN, NaN];
  for (let k = 0; k < N; k++) {
    const t = k * dt;
    vwHistory[k] = vw;
    if (k % 30 === 0) frontKph = Math.round(v * 3.6);
    if (k % 20 === 0) rearKph = Math.round(vw * 3.6);
    if (k % 40 === 0) motorKph = vwHistory[Math.max(k - 151, 0)] * 3.6;
    if (k % 10 === 0) {
      const apps = Math.min(95, t / 0.15 * 95);
      let cutRequest;
      if (tc.enable && rearKph >= 6 && apps >= 30) {
        const slip = (rearKph - frontKph) / Math.max(rearKph, 10) * 100;
        slipFilt = tc.alpha * slip + (1 - tc.alpha) * slipFilt;
        const err = slipFilt - tc.target;
        const maxCut = Math.max(baseTorque - tc.minTorq, 0);
        const pTerm = tc.Kp * err;
        const invLag = (invTorqueEst - torqueCmd) > 1;
        if (!(err > 0 && ((pTerm + integral) >= maxCut || invLag))) integral += tc.Ki * err * 0.01;
        integral = Math.min(Math.max(integral, 0), maxCut);
        cutRequest = Math.min(Math.max(pTerm + integral, 0), maxCut);
      } else { slipFilt = 0; integral = 0; cutRequest = 0; }
      cut = Math.max(cutRequest, cut - tc.recovery * 0.01); cut = Math.max(cut, 0);
      const rampTorque = Math.min(Math.max(car.Tlow + (motorKph - car.rampStart) / (car.rampEnd - car.rampStart) * (car.Tmax - car.Tlow),
                                           Math.min(car.Tlow, car.Tmax)), car.Tmax);
      const driverTorq = (apps - 5) / 90 * car.Tmax * (apps >= 5 ? 1 : 0);
      baseTorque = Math.min(rampTorque, driverTorq);
      let limit = rampTorque;
      if (tc.enable && cut > 0.5) limit = Math.min(limit, Math.max(baseTorque - cut, tc.minTorq));
      const motorRadS = motorKph / rpmToKph * 2 * Math.PI / 60;
      const powerLimit = car.Pmax / Math.max(motorRadS, 1e-3);
      torqueCmd = Math.min(driverTorq, limit, powerLimit);
      invTorqueEst = invTorqueEst + Math.min(Math.max(torqueCmd - invTorqueEst, -16.7), 16.7);
    }
    cmdHistory[k] = torqueCmd;
    const delayedCmd = cmdHistory[Math.max(k - 35, 0)];
    invTorque = invTorque + Math.min(Math.max(delayedCmd - invTorque, -1.67), 1.67);
    const overshoot = 1 + 0.17 * Math.max(0, 1 - vw * 3.6 / 30);
    motorTorque = motorTorque + (invTorque * overshoot - motorTorque) * dt / 0.02;
    const slipRatio = (vw - v) / Math.max(v, 1);
    const grip = car.gripStart + (car.gripMax - car.gripStart) * Math.min(1, v / 4);
    const tyreForce = grip * Math.tanh(slipRatio / 0.08) *
                      (1 - car.gripDrop * Math.min(Math.max((Math.abs(slipRatio) - 0.15) / 0.5, 0), 1));
    const drag = 0.6 * car.CdA * v * v;
    vw = Math.max(vw + (car.a1 * motorTorque - car.a2 * tyreForce) * dt, 0);
    v = Math.max(v + (tyreForce - drag) / car.mass * dt, 0);
    x = x + v * dt;
    for (let m = 0; m < 5; m++) if (isNaN(times[m]) && x >= marks[m]) times[m] = t;
    if (x >= marks[4]) break;
  }
  return times;
}
function bestLaunch(tc, car, minRamp) {
  const Tlows = [80, 100, 120, 140, 160, 180, 200, 220, 231];
  const Tmaxs = [120, 140, 160, 180, 200, 220, 231];
  const targets = tc.enable ? [6, 10, 15, 20, 25, 30] : [tc.target];
  const tol = 0.02, R = [];
  for (const g of targets) for (const Tl of Tlows) for (const Tm of Tmaxs) {
    if (Tm < Tl + minRamp) continue;
    const t = launchSim(Object.assign({}, tc, { target: g }), Object.assign({}, car, { Tlow: Tl, Tmax: Tm }));
    R.push([Tl, Tm, g, t[4]]);
  }
  const best = Math.min(...R.map(x => x[3]).filter(isFinite));
  const near = R.filter(x => x[3] <= best + tol);
  let k = 0; for (let i = 1; i < near.length; i++) if (near[i][1] * 1000 + near[i][0] < near[k][1] * 1000 + near[k][0]) k = i;
  const b = { Tlow: near[k][0], Tmax: near[k][1], target: near[k][2] };
  b.times = launchSim(Object.assign({}, tc, { target: b.target }), Object.assign({}, car, { Tlow: b.Tlow, Tmax: b.Tmax }));
  return b;
}

// ---------------- config.h block (configBlock)
const f1 = x => x.toFixed(1);
function configBlock(title, d, notes) {
  const L = ['// ===== ' + title + ' ====='];
  (notes || []).forEach(n => L.push('// ' + n));
  L.push('#define LOW_TORQUE        ' + f1(d.LOW_TORQUE) + '    // Nm  - torque limit below ramp start');
  L.push('#define TORQUE_RAMP_START  ' + f1(d.TORQUE_RAMP_START) + '     // kph - speed at which ramp begins');
  L.push('#define TORQUE_RAMP_END    ' + f1(d.TORQUE_RAMP_END) + '    // kph - speed at which full torque is reached');
  L.push('#define TC_ENABLE          ' + d.TC_ENABLE + '       // 1 = TC on, 0 = TC off');
  if (d.TC_ENABLE && d.TC) {
    const t = d.TC;
    L.push('#define TC_SLIP_TARGET     ' + f1(t.TC_SLIP_TARGET) + '     // %   - slip the controller holds: (rear - front) / rear');
    L.push('#define TC_KP              ' + f1(t.TC_KP) + '     // Nm per %       - instant cut per % of slip above target');
    L.push('#define TC_KI              ' + f1(t.TC_KI) + '    // Nm per % per s - cut builds while slip stays above target');
    L.push('#define TC_RECOVERY_RATE   ' + f1(t.TC_RECOVERY_RATE) + '   // Nm/s - fastest the torque comes back after a cut');
    L.push('#define TC_MIN_TORQUE      ' + f1(t.TC_MIN_TORQUE) + '    // Nm  - TC never cuts the drive torque below this');
    L.push('#define TC_SLIP_REF_SPEED  ' + f1(t.TC_SLIP_REF_SPEED) + '    // kph - slip denominator never goes below this');
    L.push('#define TC_SLIP_ALPHA      ' + f1(t.TC_SLIP_ALPHA) + '     // [0-1] slip low-pass filter: 1.0 = no filtering');
    L.push('#define TC_MIN_SPEED       ' + f1(t.TC_MIN_SPEED) + '     // kph - speed below which TC is inactive');
    L.push('#define TC_MIN_APPS        ' + f1(t.TC_MIN_APPS) + '    // %   - throttle below which drive TC is inactive');
    L.push('#define TC_FRONT_DIFF_PCT  ' + f1(t.TC_FRONT_DIFF_PCT) + '    // %   - fronts disagree by more than this = suspect dropout');
    L.push('#define TC_WSS_DEAD_SPEED  ' + f1(t.TC_WSS_DEAD_SPEED) + '    // kph - both fronts reading 0 above this rear speed ...');
    L.push('#define TC_WSS_DEAD_MS     ' + Math.round(t.TC_WSS_DEAD_MS) + '    // ms  - ... for this long = no WSS data, drive TC suspended');
    L.push('#define TC_LOOP_DT         ' + t.TC_LOOP_DT.toFixed(2) + '    // s   - must match EVERY_N_MILLIS(10) in main');
  } else {
    L.push('#define TC_SLIP_TARGET     ' + f1(d.TC_SLIP_TARGET) + '     // %   - slip the controller holds: (rear - front) / rear');
  }
  L.push('#define TC_REGEN_ENABLE    ' + d.TC_REGEN_ENABLE + '       // 1 = regen TC on, 0 = off');
  L.push('#define MAX_POWER         ' + Math.round(d.MAX_POWER) + '     // W   - max power (the PEN applies its efficiency factor)');
  L.push('#define MAX_REGEN_TORQUE  ' + f1(d.MAX_REGEN_TORQUE) + "      // Nm  - regen at full lift [VALUE LIMITS = 5 to 100] Don't set to 0!");
  L.push('#define MAX_MOTOR_TORQUE  ' + f1(d.MAX_MOTOR_TORQUE) + '     // Nm  - [VALUE LIMITS = 0 to 231]');
  return L;
}

// ---------------- The planner (plan_event.m)
// inp: {event: 'AutoX'|'Endurance'|'Skid'|'Accel', driverMass, SOC, packTemp, grip: 'High'|'Medium'|'Low', date}
// Returns {header, warnings[], blocks[{title, lines[]}], summary[], table[] (Endurance), text} - text = MATLAB printout
function plan(inp, P0, LAPS) {
  const refDriverMass = 80, autoxKm = 2, minRamp = 10, raceKm = 22;
  // Endurance points use ONE fixed field so temps / SOCs compare: 10 % quicker, 15 % less energy than the model's own
  // sweep at 80 kg, SOC 90 %, 25 degC, High grip (best 1638 s, lowest 2.77 kWh - 02/12/26). Redo if the models change.
  const fieldTmin = 1490, fieldEmin = 2.35;
  const gripTable = [['High', 1.0, 0.0, 80, 117.5], ['Medium', 0.8, 0.1, 50, 102.5], ['Low', 0.6, 0.2, 30, 87.5]];
  const g = gripTable.findIndex(x => x[0].toLowerCase() === inp.grip.toLowerCase());
  const tcDef = { TC_SLIP_TARGET: 6.0, TC_KP: 8.0, TC_KI: 60.0, TC_RECOVERY_RATE: 600.0, TC_MIN_TORQUE: 60.0,
                  TC_SLIP_REF_SPEED: 10.0, TC_SLIP_ALPHA: 0.5, TC_MIN_SPEED: 6.0, TC_MIN_APPS: 30.0,
                  TC_FRONT_DIFF_PCT: 15.0, TC_WSS_DEAD_SPEED: 15.0, TC_WSS_DEAD_MS: 1000, TC_LOOP_DT: 0.01 };
  const tc0 = { enable: 0, target: tcDef.TC_SLIP_TARGET, Kp: tcDef.TC_KP, Ki: tcDef.TC_KI,
                recovery: tcDef.TC_RECOVERY_RATE, minTorq: tcDef.TC_MIN_TORQUE, alpha: tcDef.TC_SLIP_ALPHA };
  const ramp = [7, 40], penEff = 0.89, maxPowerW = 76000;
  const { driverMass, SOC, packTemp } = inp;
  const p = Object.assign({}, P0, { ZERO_TORQUE_APPS: 5 });
  p.m = P0.m + (driverMass - refDriverMass);
  const base = `${driverMass.toFixed(0)} kg driver, SOC ${SOC.toFixed(0)} %, hottest ${packTemp.toFixed(0)} degC | NU26 planner ${inp.date}`;
  const cond = `${gripTable[g][0]} grip, ` + base;
  const out = { header: cond, warnings: [], blocks: [], summary: [], table: null, text: [] };
  const say = s => out.text.push(s);
  say(`NU26 EVENT PLANNER - ${inp.event}`); say(cond); say('');

  const { DCL } = currentLimitsPEN(p, packTemp, SOC / 100);
  const Vt = batteryOCV(p, SOC / 100) - DCL * batteryR(p, packTemp - p.dTmax);
  const car = { mass: 300 + driverMass - refDriverMass, a1: 0.579, a2: 0.0392, CdA: 1.3,
                gripMax: 2650 * gripTable[g][1], gripStart: 1600 * gripTable[g][1], gripDrop: gripTable[g][2],
                Tlow: 160, Tmax: 220, rampStart: ramp[0], rampEnd: ramp[1], Pmax: Math.min(maxPowerW * penEff, DCL * Vt * 0.92) };
  const d = { LOW_TORQUE: 160, TORQUE_RAMP_START: ramp[0], TORQUE_RAMP_END: ramp[1], TC_ENABLE: 0,
              TC_SLIP_TARGET: tc0.target, TC_REGEN_ENABLE: 0, MAX_POWER: maxPowerW, MAX_REGEN_TORQUE: 5, MAX_MOTOR_TORQUE: 220 };
  const block = (title, dd, notes) => { const L = configBlock(title, dd, notes); out.blocks.push({ title, lines: L }); L.forEach(say); };
  const warn = s => { out.warnings.push(s); say('! ' + s); };
  if (packTemp >= p.T_derateStart) warn(`Hottest cell ${packTemp.toFixed(0)} degC: the PEN is already cutting current (DCL ${DCL.toFixed(0)} A). Cool the pack.`);

  const fmtTimes = t => `10 m ${t[0].toFixed(2)} s, 20 m ${t[1].toFixed(2)} s, 40 m ${t[2].toFixed(2)} s, 60 m ${t[3].toFixed(2)} s, 75 m ${t[4].toFixed(2)} s`;
  const ev = inp.event.toLowerCase();
  if (ev === 'accel') {
    const bOff = bestLaunch(tc0, car, minRamp);
    const bOn = bestLaunch(Object.assign({}, tc0, { enable: 1 }), car, minRamp);
    for (const b of [bOff, bOn]) {
      const on = b === bOn ? 1 : 0;
      const dd = Object.assign({}, d, { LOW_TORQUE: b.Tlow, MAX_MOTOR_TORQUE: b.Tmax, TC_ENABLE: on });
      if (on) dd.TC = Object.assign({}, tcDef, { TC_SLIP_TARGET: b.target });
      block(`Accel, TC ${on ? 'ON' : 'OFF'} | ${cond}`, dd, ['model: ' + fmtTimes(b.times)]);
      say('');
    }
    const faster = bOff.times[4] <= bOn.times[4] ? 'OFF' : 'ON';
    out.summary.push(`TC ${faster} is ${Math.abs(bOff.times[4] - bOn.times[4]).toFixed(2)} s quicker to 75 m.`);
    out.summary.push('Launch model: no-TC within 0.06 s of the 22/11 TA logs; TC ON (rear-WSS slip, V6.6) is untested on track.');
    out.summary.forEach(say);
  } else if (ev === 'skid') {
    for (let k = 0; k < 3; k++) {
      const dd = Object.assign({}, d, { MAX_MOTOR_TORQUE: gripTable[k][4], LOW_TORQUE: gripTable[k][4] - minRamp });
      block(`Skid, ${gripTable[k][0]} grip${k === g ? ' (TODAY)' : ''} | ${base}`, dd);
      say('');
    }
  } else if (ev === 'autox' || ev === 'endurance') {
    const bOff = bestLaunch(tc0, car, minRamp);
    const bOn = bestLaunch(Object.assign({}, tc0, { enable: 1 }), car, minRamp);
    const b = bOn.times[4] < bOff.times[4] ? bOn : bOff;
    d.LOW_TORQUE = b.Tlow; d.MAX_MOTOR_TORQUE = b.Tmax; d.TC_ENABLE = b === bOn ? 1 : 0;
    if (d.TC_ENABLE) d.TC = Object.assign({}, tcDef, { TC_SLIP_TARGET: b.target });
    const lapLen = LAPS.reduce((a, l) => a + l.s[l.s.length - 1], 0) / LAPS.length;
    const q = Object.assign({}, p, { kDrive: p.kDriveAX, Tmax: d.MAX_MOTOR_TORQUE });
    const T0 = packTemp - p.dTmax;
    if (ev === 'autox') {
      Object.assign(q, { MAX_POWER: d.MAX_POWER, MAX_REGEN_TORQUE: d.MAX_REGEN_TORQUE, TregenCap: d.MAX_REGEN_TORQUE });
      const r = simEndurance(q, LAPS, Math.ceil(autoxKm * 1000 / lapLen), T0, SOC / 100);
      const e = r[r.length - 1];
      block('AutoX | ' + cond, d, [`model: 75 m launch ${b.times[4].toFixed(2)} s (TC ${d.TC_ENABLE ? 'on' : 'off'})`]);
      say('');
      out.summary.push(`After ${autoxKm.toFixed(0)} km of flat-out runs: hottest cell ~${e.Thot.toFixed(0)} degC (+${(e.Thot - packTemp).toFixed(1)}), SOC ${(100 * e.soc).toFixed(0)} %.`);
      out.summary.push("That is roughly the pack Endurance starts with unless it's cooled in between.");
      out.summary.forEach(say);
    } else {
      d.MAX_REGEN_TORQUE = gripTable[g][3];
      Object.assign(q, { MAX_REGEN_TORQUE: d.MAX_REGEN_TORQUE, TregenCap: d.MAX_REGEN_TORQUE });
      const nLaps = Math.ceil(raceKm * 1000 / lapLen);
      const Ps = [76, 50, 40, 30, 25, 20, 15, 12, 10, 8].map(x => x * 1e3);
      const R = Ps.map(P => {
        const r = simEndurance(Object.assign({}, q, { MAX_POWER: P }), LAPS, nLaps, T0, SOC / 100);
        const hotStart = [packTemp].concat(r.slice(0, -1).map(x => x.Thot));
        return { P, time: r.reduce((a, x) => a + x.t, 0), E: r.reduce((a, x) => a + x.E, 0),
                 hot: Math.max(...r.map(x => x.Thot)), soc: r[r.length - 1].soc,
                 regenLaps: hotStart.filter(x => x < p.T_chargeMax).length, minDCL: Math.min(...r.map(x => x.DCL)) };
      });
      R.forEach(x => { const Tmin = Math.min(fieldTmin, x.time), Emin = Math.min(fieldEmin, x.E);   // a run that beats the field becomes it
        x.pts = (x.hot < p.T_rule ? 1 : 0) * (scoreEndurance(x.time, Tmin) + scoreEfficiency(x.time, x.E, Tmin, Emin, 0.90, raceKm)); });
      let kb = 0; R.forEach((x, k) => { if (x.pts > R[kb].pts) kb = k; });
      const B = R[kb]; d.MAX_POWER = B.P;
      const mm = Math.floor(B.time / 60), ss = (B.time - 60 * mm).toFixed(1).padStart(4, '0');
      block('Endurance | ' + cond, d, [`model: ${mm}:${ss}, ${B.E.toFixed(2)} kWh, hottest ${B.hot.toFixed(1)} degC at the finish, regen ${B.regenLaps}/${nLaps} laps, SOC -> ${(100 * B.soc).toFixed(0)} %`]);
      say('');
      out.table = R.map((x, k) => Object.assign({ best: k === kb }, x));
      say('MAX_POWER     time      kWh   hottest     SOC  min DCL   points');
      R.forEach((x, k) => say(`${(x.P / 1e3).toFixed(0).padStart(7)}kW ${x.time.toFixed(0).padStart(7)}s ${x.E.toFixed(2).padStart(8)} ${x.hot.toFixed(1).padStart(8)}C ${(100 * x.soc).toFixed(0).padStart(6)}% ${x.minDCL.toFixed(0).padStart(7)}A ${x.pts.toFixed(1).padStart(8)}${k === kb ? '  <- best' : ''}`));
      if (B.hot >= p.T_derateEnd - 2) warn('Hottest cell ends within 2 degC of the 10 A current floor - consider the next MAX_POWER down.');
      if (B.soc < 0.15) warn(`Ends at ${(100 * B.soc).toFixed(0)} % SOC - little margin.`);
      out.summary.push('Drivers flat out = the 13/11 SMSP autocross laps (dry). Heat errs on the safe side. Points use one fixed assumed field, so they compare across temps and SOCs.');
      out.summary.push(`Regen ${d.MAX_REGEN_TORQUE.toFixed(0)} Nm hasn't been run on track - check rear stability.`);
      out.summary.forEach(say);
    }
  } else throw new Error('event must be AutoX, Endurance, Skid or Accel');
  out.text = out.text.join('\n');
  return out;
}

if (typeof module !== 'undefined') module.exports = { plan, launchSim, bestLaunch, simEndurance, configBlock, batteryOCV, currentLimitsPEN };
