// The iOS simulators the Safari tests run on, found by name with `xcrun simctl` (newest iOS first) and
// booted when needed. A device that isn't installed is skipped with a note on how to add it.
import { execFileSync } from 'node:child_process';

/** The default set: the smallest and a large iPhone, an iPad and the iPad mini. */
export const DEFAULT_DEVICES = ['iPhone 13 mini', 'iPhone 16 Pro', 'iPad (A16)', 'iPad mini (6th generation)'];

export type Device = { name: string; udid: string; runtime: string; state: string };

const simctl = (...args: string[]): string => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' });

const runtimeVersion = (runtime: string): number[] =>
  (runtime.match(/iOS-(\d+)-(\d+)/)?.slice(1) ?? ['0', '0']).map(Number);

const newer = (a: Device, b: Device): number => {
  const [x, y] = [runtimeVersion(a.runtime), runtimeVersion(b.runtime)];
  return y[0] - x[0] || y[1] - x[1];
};

/** The installed simulator with this name on the newest iOS (a booted one first among equals), or null. */
export const findDevice = (name: string): Device | null => {
  const list = JSON.parse(simctl('list', 'devices', 'available', '--json')) as {
    devices: Record<string, { name: string; udid: string; state: string }[]>;
  };
  const matches = Object.entries(list.devices)
    .filter(([runtime]) => runtime.includes('.iOS-'))
    .flatMap(([runtime, devices]) => devices.filter((d) => d.name === name).map((d) => ({ ...d, runtime })));
  return matches.sort((a, b) => newer(a, b) || Number(b.state === 'Booted') - Number(a.state === 'Booted'))[0] ?? null;
};

/** Boots the simulator (true if this booted it) and opens Safari once: on a simulator where Safari has never run, safaridriver's
 *  session request hangs. */
export const boot = (device: Device): boolean => {
  const booted = device.state !== 'Booted';
  if (booted) simctl('boot', device.udid);
  simctl('bootstatus', device.udid, '-b');
  simctl('launch', device.udid, 'com.apple.mobilesafari');
  execFileSync('sleep', ['3']);
  return booted;
};

/** Closes Safari in the simulator and opens it again: after its session died, the old Safari may answer nothing. */
export const reopenSafari = (device: Device): void => {
  try {
    simctl('terminate', device.udid, 'com.apple.mobilesafari');
  } catch {
    // It wasn't running.
  }
  simctl('launch', device.udid, 'com.apple.mobilesafari');
  execFileSync('sleep', ['3']);
};

/** Shuts a simulator down. The run shuts down each one it booted when done with it: with the last device still
 *  running, safaridriver 27 dropped the connection to the next one ("fetch failed"). */
export const shutdown = (device: Device): void => {
  simctl('shutdown', device.udid);
};

export const iosVersion = (device: Device): string => runtimeVersion(device.runtime).join('.');
